/**
 * Jest transformer for ESM-only dependencies of pdfmake 0.3 (pdfkit -> fontkit,
 * restructure, unicode-properties, ...). Node >= 22.12 loads them natively via
 * require(esm), but Jest's module system cannot, so tests transpile them to CJS.
 */
const ts = require('typescript');

module.exports = {
  process(source, filename) {
    const code = source.replace(
      /\bimport\.meta\.url\b/g,
      'require("node:url").pathToFileURL(__filename).href',
    );
    const { outputText } = ts.transpileModule(code, {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        allowJs: true,
      },
    });
    return { code: outputText };
  },
};
