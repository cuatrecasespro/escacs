import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
const assets={
 'engine/stockfish-19-lite-single.js':'stockfish/bin/stockfish-19-lite-single.js',
 'engine/stockfish-19-lite-single.wasm':'stockfish/bin/stockfish-19-lite-single.wasm',
 'engine/stockfish-license.txt':'stockfish/Copying.txt',
 'engine/espeak-ng.wasm':'espeak-ng/dist/espeak-ng.wasm',
 'engine/espeak-license.txt':'espeak-ng/LICENSE',
};
mkdirSync('public/engine',{recursive:true});
for(const [target,source] of Object.entries(assets))copyFileSync(`node_modules/${source}`,`public/${target}`);
// Keep the worker's entry and Emscripten glue in one module, so starting it
// offline requires no separate worker-module import request.
const glue=readFileSync('node_modules/espeak-ng/dist/espeak-ng.js','utf8');
const found=glue.match(/export default\s+(\w+)\s*;/);
if(!found)throw new Error('No s’ha trobat l’exportació d’eSpeak');
const worker=readFileSync('scripts/voice-worker.js','utf8');
writeFileSync('public/voice-worker.js',glue.replace(found[0],`const ESpeak = ${found[1]};`)+`\n${worker}`);
