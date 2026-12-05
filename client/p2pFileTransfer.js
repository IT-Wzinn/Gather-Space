// client/p2pFileTransfer.js
// Bộ chia gói, kiểm soát luồng backpressure và ghép file cho WebRTC DataChannel (SCTP/UDP)
// 100% dữ liệu file truyền trực tiếp P2P giữa các trình duyệt, không đi qua Server.

(function (root, factory) {
  const exported = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.P2PFileTransfer = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const FILE_CHANNEL_LABEL = 'file-transfer';
  const DEFAULT_CHUNK_SIZE = 16384; // 16 KB — tương thích an toàn trên mọi trình duyệt WebRTC
  const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024; // Giới hạn an toàn 100 MB
  const BUFFERED_HIGH_WATER = 256 * 1024; // 256 KB
  const BUFFERED_LOW_THRESHOLD = 64 * 1024; // 64 KB
  const FRAME_MAGIC = [0x47, 0x53, 0x46, 0x54]; // 'GSFT'
  const FRAME_VERSION = 1;

  function encodeAscii(str) {
    const clean = String(str || '');
    const out = new Uint8Array(clean.length);
    for (let i = 0; i < clean.length; i++) {
      out[i] = clean.charCodeAt(i) & 0x7f;
    }
    return out;
  }

  function decodeAscii(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      out += String.fromCharCode(bytes[i]);
    }
    return out;
  }

  function generateTransferId() {
    return `ft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function formatFileSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function formatTransferSpeed(bytesPerSec) {
    const bps = Number(bytesPerSec) || 0;
    if (bps <= 0) return '0 KB/s';
    if (bps < 1024 * 1024) return `${Math.max(1, Math.round(bps / 1024))} KB/s`;
    return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  }

  /**
   * Tạo gói metadata mô tả file trước khi truyền các chunk nhị phân.
   */
  function buildFileMeta(transferId, fileMeta, chunkSize = DEFAULT_CHUNK_SIZE) {
    if (!transferId || typeof transferId !== 'string' || transferId.length > 120) {
      throw new Error('Invalid transferId');
    }
    const safeChunkSize = Math.max(1024, Math.min(65536, Number(chunkSize) || DEFAULT_CHUNK_SIZE));
    const name = String((fileMeta && fileMeta.name) || 'file.bin').slice(0, 255);
    const size = Number(fileMeta && fileMeta.size);
    if (!Number.isFinite(size) || size < 0 || size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`Invalid file size (max ${formatFileSize(MAX_FILE_SIZE_BYTES)})`);
    }
    const mimeType = String((fileMeta && (fileMeta.type || fileMeta.mimeType)) || 'application/octet-stream').slice(0, 128);
    const totalChunks = size === 0 ? 0 : Math.ceil(size / safeChunkSize);

    return {
      type: 'file-meta',
      transferId,
      name,
      size,
      mimeType,
      chunkSize: safeChunkSize,
      totalChunks
    };
  }

  /**
   * Đóng gói 1 chunk nhị phân kèm header 'GSFT' + transferId + chunkIndex.
   */
  function encodeChunkFrame(transferId, chunkIndex, chunkData) {
    const idBytes = encodeAscii(transferId);
    if (idBytes.length === 0 || idBytes.length > 255) {
      throw new Error('transferId length out of range');
    }
    const payload = chunkData instanceof Uint8Array ? chunkData : new Uint8Array(chunkData);
    const headerLen = 4 + 1 + 1 + 4 + idBytes.length;
    const frame = new Uint8Array(headerLen + payload.byteLength);

    frame[0] = FRAME_MAGIC[0];
    frame[1] = FRAME_MAGIC[1];
    frame[2] = FRAME_MAGIC[2];
    frame[3] = FRAME_MAGIC[3];
    frame[4] = FRAME_VERSION;
    frame[5] = idBytes.length;

    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    view.setUint32(6, chunkIndex >>> 0, false);
    frame.set(idBytes, 10);
    frame.set(payload, headerLen);

    return frame.buffer;
  }

  /**
   * Giải mã frame nhị phân nhận được từ DataChannel.
   */
  function decodeChunkFrame(rawData) {
    const bytes = rawData instanceof Uint8Array
      ? rawData
      : new Uint8Array(rawData && rawData.buffer ? rawData.buffer : rawData);

    if (bytes.byteLength < 10) {
      throw new Error('Chunk frame too short');
    }
    if (
      bytes[0] !== FRAME_MAGIC[0]
      || bytes[1] !== FRAME_MAGIC[1]
      || bytes[2] !== FRAME_MAGIC[2]
      || bytes[3] !== FRAME_MAGIC[3]
    ) {
      throw new Error('Invalid chunk frame magic');
    }
    if (bytes[4] !== FRAME_VERSION) {
      throw new Error(`Unsupported chunk frame version: ${bytes[4]}`);
    }
    const idLen = bytes[5];
    const headerLen = 10 + idLen;
    if (idLen === 0 || bytes.byteLength < headerLen) {
      throw new Error('Malformed chunk frame header');
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const chunkIndex = view.getUint32(6, false);
    const transferId = decodeAscii(bytes.subarray(10, headerLen));
    const payload = bytes.slice(headerLen);

    return { transferId, chunkIndex, payload };
  }

  /**
   * Bộ ghép chunk phía người nhận, kiểm tra đủ số chunk và dung lượng trước khi tạo Blob.
   */
  class P2PFileReassembler {
    constructor(meta) {
      if (!meta || meta.type !== 'file-meta' || !meta.transferId) {
        throw new Error('Invalid file metadata');
      }
      if (!Number.isInteger(meta.totalChunks) || meta.totalChunks < 0) {
        throw new Error('Invalid totalChunks');
      }
      if (!Number.isFinite(meta.size) || meta.size < 0 || meta.size > MAX_FILE_SIZE_BYTES) {
        throw new Error('Invalid file size');
      }
      this.transferId = meta.transferId;
      this.name = String(meta.name || 'file.bin');
      this.size = meta.size;
      this.mimeType = String(meta.mimeType || 'application/octet-stream');
      this.chunkSize = meta.chunkSize || DEFAULT_CHUNK_SIZE;
      this.totalChunks = meta.totalChunks;
      this.chunks = new Array(this.totalChunks);
      this.receivedCount = 0;
      this.receivedBytes = 0;
      this.startedAt = Date.now();
    }

    pushChunk(chunkIndex, payloadBytes) {
      if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= this.totalChunks) {
        throw new Error(`Chunk index out of range: ${chunkIndex}`);
      }
      const bytes = payloadBytes instanceof Uint8Array ? payloadBytes : new Uint8Array(payloadBytes);
      if (this.chunks[chunkIndex]) {
        return this.getProgress();
      }
      if (this.receivedBytes + bytes.byteLength > this.size) {
        throw new Error('Received bytes exceed declared file size');
      }
      this.chunks[chunkIndex] = bytes;
      this.receivedCount += 1;
      this.receivedBytes += bytes.byteLength;
      return this.getProgress();
    }

    getProgress() {
      const percent = this.size === 0
        ? 100
        : Math.min(100, Math.round((this.receivedBytes / this.size) * 100));
      const elapsedSec = Math.max(0.05, (Date.now() - this.startedAt) / 1000);
      return {
        transferId: this.transferId,
        receivedBytes: this.receivedBytes,
        totalBytes: this.size,
        receivedChunks: this.receivedCount,
        totalChunks: this.totalChunks,
        percent,
        speedBps: this.receivedBytes / elapsedSec
      };
    }

    isComplete() {
      return this.receivedCount === this.totalChunks && this.receivedBytes === this.size;
    }

    complete() {
      if (!this.isComplete()) {
        throw new Error(`Transfer incomplete (${this.receivedCount}/${this.totalChunks} chunks)`);
      }
      const merged = new Uint8Array(this.size);
      let offset = 0;
      for (let i = 0; i < this.totalChunks; i++) {
        const part = this.chunks[i];
        merged.set(part, offset);
        offset += part.byteLength;
      }
      this.chunks = [];
      const blob = typeof Blob !== 'undefined'
        ? new Blob([merged], { type: this.mimeType })
        : null;
      return {
        transferId: this.transferId,
        name: this.name,
        size: this.size,
        mimeType: this.mimeType,
        data: merged,
        blob
      };
    }
  }

  function waitForBufferedAmountLow(dc, signal) {
    return new Promise((resolve, reject) => {
      if (!dc || dc.readyState !== 'open') {
        reject(new Error('DataChannel is not open'));
        return;
      }
      if (signal && signal.aborted) {
        reject(new Error('Transfer cancelled'));
        return;
      }
      if ((dc.bufferedAmount || 0) <= BUFFERED_LOW_THRESHOLD) {
        resolve();
        return;
      }

      try {
        dc.bufferedAmountLowThreshold = BUFFERED_LOW_THRESHOLD;
      } catch (_) {}

      let settled = false;
      let pollTimer = null;
      const cleanup = () => {
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        if (typeof dc.removeEventListener === 'function') {
          dc.removeEventListener('bufferedamountlow', onLow);
          dc.removeEventListener('close', onClose);
        } else if (dc.onbufferedamountlow === onLow) {
          dc.onbufferedamountlow = null;
        }
        if (signal && typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onAbort);
        }
      };

      const finish = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) reject(err);
        else resolve();
      };

      const onLow = () => finish();
      const onClose = () => finish(new Error('DataChannel closed during transfer'));
      const onAbort = () => finish(new Error('Transfer cancelled'));

      if (typeof dc.addEventListener === 'function') {
        dc.addEventListener('bufferedamountlow', onLow);
        dc.addEventListener('close', onClose);
      } else {
        dc.onbufferedamountlow = onLow;
      }
      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort);
      }

      // Guard phòng trường hợp môi trường không tự phát event bufferedamountlow
      pollTimer = setInterval(() => {
        if (signal && signal.aborted) {
          finish(new Error('Transfer cancelled'));
          return;
        }
        if (!dc || dc.readyState !== 'open') {
          finish(new Error('DataChannel closed during transfer'));
          return;
        }
        if ((dc.bufferedAmount || 0) <= BUFFERED_LOW_THRESHOLD) {
          finish();
        }
      }, 25);
    });
  }

  async function readSliceAsBytes(file, start, end) {
    const slice = file.slice(start, end);
    if (typeof slice.arrayBuffer === 'function') {
      const ab = await slice.arrayBuffer();
      return new Uint8Array(ab);
    }
    if (slice instanceof Uint8Array) {
      return slice;
    }
    if (typeof FileReader !== 'undefined') {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result));
        reader.onerror = () => reject(reader.error || new Error('File read error'));
        reader.readAsArrayBuffer(slice);
      });
    }
    throw new Error('Unsupported file slice type');
  }

  /**
   * Gửi toàn bộ file qua WebRTC DataChannel kèm chunking và backpressure control.
   */
  async function sendFileOverDataChannel(dc, file, options = {}) {
    if (!dc || dc.readyState !== 'open') {
      throw new Error('Kênh P2P DataChannel chưa sẵn sàng');
    }
    if (!file) {
      throw new Error('Không có file để gửi');
    }

    const transferId = options.transferId || generateTransferId();
    const chunkSize = options.chunkSize || DEFAULT_CHUNK_SIZE;
    const signal = options.signal || null;
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;

    const meta = buildFileMeta(transferId, file, chunkSize);
    const startedAt = Date.now();
    let sentBytes = 0;

    dc.send(JSON.stringify(meta));
    if (onProgress) {
      onProgress({
        transferId,
        sentBytes: 0,
        totalBytes: meta.size,
        sentChunks: 0,
        totalChunks: meta.totalChunks,
        percent: meta.size === 0 ? 100 : 0,
        speedBps: 0
      });
    }

    try {
      for (let chunkIndex = 0; chunkIndex < meta.totalChunks; chunkIndex++) {
        if (signal && signal.aborted) {
          throw new Error('Transfer cancelled');
        }
        if (dc.readyState !== 'open') {
          throw new Error('DataChannel closed during transfer');
        }
        if ((dc.bufferedAmount || 0) >= BUFFERED_HIGH_WATER) {
          await waitForBufferedAmountLow(dc, signal);
        }

        const start = chunkIndex * meta.chunkSize;
        const end = Math.min(meta.size, start + meta.chunkSize);
        const bytes = await readSliceAsBytes(file, start, end);
        const frame = encodeChunkFrame(transferId, chunkIndex, bytes);

        dc.send(frame);
        sentBytes += bytes.byteLength;

        if (onProgress) {
          const elapsedSec = Math.max(0.05, (Date.now() - startedAt) / 1000);
          onProgress({
            transferId,
            sentBytes,
            totalBytes: meta.size,
            sentChunks: chunkIndex + 1,
            totalChunks: meta.totalChunks,
            percent: Math.min(100, Math.round((sentBytes / meta.size) * 100)),
            speedBps: sentBytes / elapsedSec
          });
        }
      }

      if (dc.readyState === 'open') {
        dc.send(JSON.stringify({ type: 'file-complete', transferId }));
      }
      return meta;
    } catch (err) {
      if (dc && dc.readyState === 'open') {
        try {
          dc.send(JSON.stringify({
            type: 'file-cancel',
            transferId,
            reason: err && err.message ? err.message : 'cancelled'
          }));
        } catch (_) {}
      }
      throw err;
    }
  }

  return {
    FILE_CHANNEL_LABEL,
    DEFAULT_CHUNK_SIZE,
    MAX_FILE_SIZE_BYTES,
    BUFFERED_HIGH_WATER,
    BUFFERED_LOW_THRESHOLD,
    generateTransferId,
    formatFileSize,
    formatTransferSpeed,
    buildFileMeta,
    encodeChunkFrame,
    decodeChunkFrame,
    P2PFileReassembler,
    sendFileOverDataChannel
  };
});
