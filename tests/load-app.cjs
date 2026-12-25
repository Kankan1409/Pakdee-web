const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

/** โหลดโค้ดจริงพร้อม import "@/…" ต่อเนื่อง · now = เวลาปัจจุบันจำลอง · globals = ตัวแปรเบราว์เซอร์ (window ...) */
function loadApp(file, mocks, now, env = {}, globals = {}) {
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return new Date(now).getTime(); }
  }
  const cache = {};
  const load = (path) => {
    if (cache[path]) return cache[path];
    const module = { exports: {} };
    cache[path] = module.exports;
    const { outputText } = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
    });
    vm.runInNewContext(outputText, {
      ...globals,
      module, exports: module.exports, Date: FakeDate, Intl, Buffer, URL, setTimeout, clearTimeout, setInterval, clearInterval,
      process: { env }, console: { log() {}, warn() {}, error() {}, info() {} },
      fetch: async () => { throw new Error('no network in tests'); },
      require: (name) => {
        if (mocks[name]) return mocks[name];
        if (!name.startsWith('@/')) return require(name);
        return load(['.ts', '.tsx'].map((ext) => `src/${name.slice(2)}${ext}`).find((p) => fs.existsSync(p)));
      },
    });
    return module.exports;
  };
  return load(file);
}

module.exports = { loadApp };
