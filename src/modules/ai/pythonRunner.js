const path = require('path');
const { spawn } = require('child_process');

const ENGINE_PATH = path.resolve(__dirname, '../../../ml/ai_engine.py');
const DEFAULT_PYTHON_BIN = process.env.PYTHON_BIN || 'python';

let workerProc = null;
let stdoutBuffer = '';
let nextReqId = 1;
const pending = new Map();

function rejectAllPending(reason) {
  for (const [id, entry] of pending.entries()) {
    clearTimeout(entry.timer);
    pending.delete(id);
    entry.reject(new Error(reason));
  }
}

function getOrSpawnWorker() {
  if (workerProc && !workerProc.killed && workerProc.exitCode === null) {
    return workerProc;
  }

  stdoutBuffer = '';
  const proc = spawn(DEFAULT_PYTHON_BIN, ['-u', ENGINE_PATH, '--worker'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    env: {
      ...process.env,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
    },
  });

  proc.stdout.setEncoding('utf8');
  proc.stderr.setEncoding('utf8');

  proc.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk;
    let nlIdx;
    while ((nlIdx = stdoutBuffer.indexOf('\n')) !== -1) {
      const line = stdoutBuffer.slice(0, nlIdx).trim();
      stdoutBuffer = stdoutBuffer.slice(nlIdx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        const entry = pending.get(msg.requestId);
        if (!entry) continue;
        clearTimeout(entry.timer);
        pending.delete(msg.requestId);
        if (msg.ok) {
          entry.resolve(msg.data);
        } else {
          entry.reject(new Error(msg.error || 'Python AI worker error'));
        }
      } catch (err) {
        // Ignore malformed non-JSON noise if any library logs cleanly
      }
    }
  });

  let stderrTail = '';
  proc.stderr.on('data', (chunk) => {
    stderrTail = (stderrTail + chunk).slice(-1000);
  });

  proc.stdin.on('error', (err) => {
    // Prevent unhandled stream 'error' (e.g. write EOF) from crashing Express
    rejectAllPending(`Python worker stdin error: ${err.message}`);
  });

  proc.on('error', (err) => {
    if (workerProc === proc) workerProc = null;
    rejectAllPending(`Failed to start Python AI worker: ${err.message}`);
  });

  proc.on('close', (code) => {
    if (workerProc === proc) workerProc = null;
    rejectAllPending(stderrTail.trim() || `Python AI worker exited with code ${code}`);
  });

  workerProc = proc;
  return proc;
}

function closePythonWorker() {
  if (!workerProc) return;
  const proc = workerProc;
  workerProc = null;
  rejectAllPending('Python AI worker closed');
  try {
    proc.stdin.end();
  } catch (_) {}
  try {
    proc.kill();
  } catch (_) {}
}

process.once('exit', () => {
  try {
    if (workerProc) workerProc.kill();
  } catch (_) {}
});

function runPythonAi(task, payload, { timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    let proc;
    try {
      proc = getOrSpawnWorker();
    } catch (err) {
      return reject(err);
    }

    const requestId = nextReqId++;
    const timer = setTimeout(() => {
      if (!pending.has(requestId)) return;
      pending.delete(requestId);
      reject(new Error(`Python AI engine timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    pending.set(requestId, { resolve, reject, timer });

    const serialized = JSON.stringify({ requestId, task, ...payload }) + '\n';
    try {
      if (proc.stdin.destroyed || !proc.stdin.writable) {
        clearTimeout(timer);
        pending.delete(requestId);
        return reject(new Error('Python AI stdin is not writable'));
      }
      proc.stdin.write(serialized, 'utf8', (err) => {
        if (err && pending.has(requestId)) {
          clearTimeout(timer);
          pending.delete(requestId);
          reject(err);
        }
      });
    } catch (err) {
      clearTimeout(timer);
      pending.delete(requestId);
      reject(err);
    }
  });
}

function warmPythonWorker() {
  return runPythonAi('ping', {}, { timeoutMs: 12000 }).catch(() => null);
}

module.exports = { runPythonAi, warmPythonWorker, closePythonWorker };
