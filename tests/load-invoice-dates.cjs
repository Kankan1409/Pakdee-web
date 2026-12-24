// โหลด src/lib/invoice-dates.ts จริงให้เทสต์ใช้
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file) {
  const exports = {};
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  vm.runInNewContext(outputText, {
    exports, Date, Intl,
    require: (name) => (name === '@/lib/utils' ? load('src/lib/utils.ts') : require(name)),
  });
  return exports;
}
module.exports = load('src/lib/invoice-dates.ts');
