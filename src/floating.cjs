'use strict';
function maintainFloating(window,mode,wanted){
 if(window.isDestroyed()||mode!=='mini'||!wanted)return;
 if(mode==='mini'&&(window.isMinimized()||!window.isVisible())){
  if(window.isMinimized())window.restore();
  window.showInactive();
 }
 if(!window.isVisible()||window.isMinimized())return;
 window.setAlwaysOnTop(true,'screen-saver');window.moveTop();
}
module.exports={maintainFloating};
