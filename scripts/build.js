import { build } from 'esbuild';
import * as sass from 'sass';
import postcss from 'postcss';
import autoprefixer from 'autoprefixer';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';

const PLUGIN_NAME = 'imgur';

async function main() {
  try {
    console.log('🚀 Starting build...');

    // 2. SCSS -> CSS -> autoprefixer -> minify
    const sassResult = sass.compile(`src/css/${PLUGIN_NAME}.scss`, { style: 'compressed' });
    const postcssResult = await postcss([autoprefixer]).process(sassResult.css, {
      from: undefined,
    });
    const minifiedCss = postcssResult.css;
    console.log('✅ SCSS compiled and minified');

    // 3. TypeScript -> minified JS (with defined CSS)
    const jsResult = await build({
      entryPoints: [`src/ts/${PLUGIN_NAME}.ts`],
      bundle: true,
      minify: true,
      format: 'esm',
      write: false,
      define: {
        __MINIFIED_CSS__: JSON.stringify(minifiedCss),
      },
    });
    const minifiedJs = jsResult.outputFiles[0].text;
    console.log('✅ TypeScript compiled and minified');

    // 4. PHP source integration
    let php = readFileSync(`src/${PLUGIN_NAME}.php`, 'utf8');
    
    // Escape for PHP string
    const escapedJs = minifiedJs.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

    php = php.replace('/* minified js here */', escapedJs);

    if (!existsSync('dist')) {
      mkdirSync('dist', { recursive: true });
    }
    writeFileSync(`dist/${PLUGIN_NAME}.inc.php`, php);
    console.log(`✨ Successfully generated dist/${PLUGIN_NAME}.inc.php`);
  } catch (err) {
    console.error('❌ Build failed:', err);
    process.exit(1);
  }
}

main();
