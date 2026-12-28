// 画像の文字を読む(Apple Vision。Mac に入っている無料の機能。Swift は SDK の版が合わず動かなかったので JavaScript から呼ぶ)
// 使い方: osascript -l JavaScript scripts/local/ocr.js <画像> [...]  → 1行に1枚の JSON {file, lines: [{text, x, y, w, h, conf}]}(座標は画面の%、y は上から)
ObjC.import('Vision'); ObjC.import('AppKit');
function run(argv){
  const out=[];
  for (const p of argv){
    const url=$.NSURL.fileURLWithPath(p);
    const req=$.VNRecognizeTextRequest.alloc.init;
    req.recognitionLevel=0; req.recognitionLanguages=$(['ja-JP','en-US']); req.usesLanguageCorrection=true;
    const h=$.VNImageRequestHandler.alloc.initWithURLOptions(url,$({}));
    h.performRequestsError($([req]),null);
    const res=req.results; const lines=[];
    for (let i=0;i<res.count;i++){ const o=res.objectAtIndex(i); const c=o.topCandidates(1).objectAtIndex(0); const b=o.boundingBox;
      lines.push({text:c.string.js, x:(b.origin.x+b.size.width/2)*100, y:(1-b.origin.y-b.size.height/2)*100, w:b.size.width*100, h:b.size.height*100, conf:c.confidence}); }
    out.push(JSON.stringify({file:p,lines}));
  }
  return out.join('\n');
}
