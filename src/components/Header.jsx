import React from 'react';
import { Map as MapIcon, Home, Download, UploadCloud, Undo, Redo, Printer } from 'lucide-react';

export const Header = ({ fileInfo, coordinateSystem, onReset, onExportDXF, onExportJSON, onOpenPrint, onLoadFile, onLoadTiffZip, onUndo, onRedo, canUndo, canRedo, includePrintLayoutInDxf = true }) => (
  <header className="flex items-center justify-between px-4 sm:px-6 py-3 bg-white border-b border-neutral-200 shadow-sm z-10 shrink-0 gap-2">
    <div className="flex items-center gap-2 text-indigo-700 shrink-0"><MapIcon className="w-6 h-6" /><h1 className="text-lg font-bold tracking-tight whitespace-nowrap">保安林凡例作図ツール</h1></div>
    {fileInfo && (
      <div className="flex items-center gap-2 sm:gap-3 flex-wrap justify-end">
        {coordinateSystem && <span className="text-xs font-semibold px-2 py-1 bg-indigo-100 text-indigo-800 rounded whitespace-nowrap">第{coordinateSystem}系</span>}
        <div className="text-xs sm:text-sm text-neutral-500 font-medium px-2.5 sm:px-3 py-1 bg-neutral-100 rounded-full max-w-[240px] truncate" title={`${fileInfo.name} (${fileInfo.size})`}>{fileInfo.name} ({fileInfo.size})</div>
        <button onClick={onExportJSON} className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-white text-indigo-700 hover:bg-indigo-50 border border-indigo-200 rounded-md transition-colors text-xs sm:text-sm font-bold shadow-sm whitespace-nowrap" title="作業状況をJSONファイルとして保存">
          <Download className="w-4 h-4" /> 作業状況保存
        </button>
        <button onClick={onExportDXF} className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-white text-indigo-700 hover:bg-indigo-50 border border-indigo-200 rounded-md transition-colors text-xs sm:text-sm font-bold shadow-sm whitespace-nowrap" title={includePrintLayoutInDxf ? 'DXFファイルとして保存（図枠・タイトル・凡例を含む）' : 'DXFファイルとして保存（図面のみ）'}>
          <Download className="w-4 h-4" /> DXF保存
        </button>
        <button onClick={onOpenPrint} className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-indigo-600 text-white hover:bg-indigo-700 border border-indigo-600 rounded-md transition-colors text-xs sm:text-sm font-bold shadow-sm whitespace-nowrap" title="A1〜A4印刷・PDF保存レイアウトを開く">
          <Printer className="w-4 h-4" /> 印刷
        </button>
        <label className="flex items-center gap-1.5 px-3 py-1.5 bg-white text-indigo-700 hover:bg-indigo-50 border border-indigo-200 rounded-md transition-colors text-sm font-bold shadow-sm cursor-pointer" title="XML/KML/作業状況ファイル追加読込">
          <UploadCloud className="w-4 h-4" /> 追加読込
          <input type="file" multiple className="hidden" accept=".xml,.kml,.json,.geojson,application/geo+json" onChange={e => { Array.from(e.target.files).forEach(f => onLoadFile(f, true)); e.target.value = ''; }} />
        </label>
        <label className="flex items-center gap-1.5 px-3 py-1.5 bg-white text-indigo-700 hover:bg-indigo-50 border border-indigo-200 rounded-md transition-colors text-sm font-bold shadow-sm cursor-pointer" title="TIFF背景(ZIP)追加読込">
          <UploadCloud className="w-4 h-4" /> TIF背景
          <input type="file" className="hidden" accept=".zip" onChange={e => { if(e.target.files[0]) onLoadTiffZip(e.target.files[0]); e.target.value = ''; }} />
        </label>
        <div className="w-px h-6 bg-neutral-300 mx-1"></div>
        <button onClick={onUndo} disabled={!canUndo} className={`flex items-center justify-center p-1.5 rounded-md transition-colors border shadow-sm ${!canUndo ? 'opacity-30 cursor-not-allowed bg-neutral-100 border-neutral-200' : 'bg-white hover:bg-neutral-50 border-neutral-300 text-neutral-700'}`} title="元に戻す(Ctrl+Z)"><Undo className="w-4 h-4" /></button>
        <button onClick={onRedo} disabled={!canRedo} className={`flex items-center justify-center p-1.5 rounded-md transition-colors border shadow-sm ${!canRedo ? 'opacity-30 cursor-not-allowed bg-neutral-100 border-neutral-200' : 'bg-white hover:bg-neutral-50 border-neutral-300 text-neutral-700'}`} title="やり直し(Ctrl+Y)"><Redo className="w-4 h-4" /></button>
        <button onClick={onReset} className="ml-2 flex items-center gap-1.5 px-3 py-1.5 bg-red-50 text-red-600 hover:bg-red-100 hover:text-red-700 border border-red-100 rounded-md transition-colors text-sm font-bold shadow-sm" title="作業をすべて破棄してリセットする">
          <Home className="w-4 h-4"/> リセット
        </button>
      </div>
    )}
  </header>
);


