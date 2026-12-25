// Build/test dependency only. The installed plugin does not invoke Python.
export const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
