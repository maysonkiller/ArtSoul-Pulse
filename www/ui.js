const icons={
 device:'M8 2h8q3 0 3 3v14q0 3-3 3H8q-3 0-3-3V5q0-3 3-3M10 18h4M10 5h4',
 add:'M4 4h16v16H4zM8 12h8M12 8v8',
 refresh:'M20 6v5h-5M4 18v-5h5M20 11a8 8 0 0 0-14-4M4 13a8 8 0 0 0 14 4',
 share:'M8 9H4v13h16V9h-4M12 15V2M8 6l4-4 4 4',
 sliders:"M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
 alarm:'M20 13a8 8 0 1 1-16 0 8 8 0 0 1 16 0M12 9v4l3 2M2 6l4-4M18 2l4 4M7 19l-2 3M17 19l2 3',
 companion:'M2 13v-2m4 6V7m4 13V4m4 12V8m4 10V6m4 7v-2',
 x:'M4 3h5l11 18h-5z M20 3l-7 8M4 21l7-8',
 call:'M6 3H4a2 2 0 0 0-2 2c1 9 8 16 17 17a2 2 0 0 0 2-2v-3l-5-3-2.5 2a16 16 0 0 1-6-6L10 8 7 3z',
 web:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20',
 form:'M14 2H5v20h14V7zM14 2v6h5M9 12h6M9 16h4',
 note:'M20 13v7H4V4h7M9 15l1-4L19 2l3 3-9 9z',
 arrow:'M4 12h16m-7-7 7 7-7 7',back:'M20 12H4m7-7-7 7 7 7',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 15v2',
 clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
 shield:'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8.5 11.5l2.5 2.5 5-5',
 mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 2.8q-1 .4-1 2M12 17v.2',
 check:'M4 12l5 5L20 6',stop:'M6 6h12v12H6z',
 copy:'M9 8h12v13H9zM5 16H3V3h12v1', up:'M12 20V4m-7 7 7-7 7 7',
 contact:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0'
}
export const icon=name=>'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[name]+'"/></svg>'
export const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
Object.assign(icons,{
 camera:'M2 7h5l2-3h6l2 3h5v13H2zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 photo:'M3 4h18v16H3zM3 16l5-5 4 4 4-5 5 5M10 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
 video:'M3 5h12v14H3zM15 10l6-3v10l-6-3',
 audio:'M3 10v4m4-8v12m5-15v18m5-14v10m4-8v6',
 apple:'M9 17V6l11-3v12M9 9l11-3M9 17a3.5 2.5 0 1 1-7 0 3.5 2.5 0 0 1 7 0M20 15a3.5 2.5 0 1 1-7 0 3.5 2.5 0 0 1 7 0',
 music:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M10 8l6 4-6 4z',
 youtube:'M2 8q0-4 4-4h12q4 0 4 4v8q0 4-4 4H6q-4 0-4-4zM10 9l5 3-5 3z',
 maps:'M20 10q0 5-8 12-8-7-8-12a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
 sms:'M21 11a9 8 0 1 1-15 6l-4 2 1.5-6A9 8 0 1 1 21 11M8 11h.2M12 11h.2M16 11h.2',
 email:'M2 5h20v14H2zM2 6l10 8L22 6',
 home:'M2 12h4l3-9 5 18 3-9h5', inbox:'M2 13l4-9h12l4 9v7H2zM2 13h6l1 3h6l1-3h6',
 close:'M6 6l12 12M6 18L18 6',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
})
export function wave(){
 let lines=''
 for(let i=0;i<62;i++){
  const t=i/61*2*Math.PI
  let d=''
  for(let j=0;j<=96;j++){
   const a=j/96*2*Math.PI
   const r=73+12*Math.sin(a*3+t)+6*Math.cos(5*a-t)+6*Math.sin(a+t*2)
   d+=(j?'L':'M')+(122+Math.cos(a)*r*1.14).toFixed(1)+' '+(102+Math.sin(a)*r).toFixed(1)
  }
  lines+='<path d="'+d+'Z"/>'
 }
 return '<svg class="wave" viewBox="0 0 244 204" aria-hidden="true"><defs><linearGradient id="tint" x2="95%" y2="60%"><stop stop-color="#b39dff"/><stop offset=".42" stop-color="#648dff"/><stop offset=".73" stop-color="#40e7eb"/><stop offset="1" stop-color="#a1ffdb"/></linearGradient></defs><g stroke="url(#tint)" stroke-width=".79" stroke-opacity=".46" fill="none">'+lines+'</g></svg>'
}
Object.assign(icons,{
 weather:'M13 18H6a4 4 0 0 1 0-8 6 6 0 0 1 12 1 3.5 3.5 0 0 1 0 7h-5M18 3V1m4 5 1-1',
 podcast:'M9 10a3 3 0 1 1 6 0 3 3 0 0 1-6 0M6 17A9 9 0 1 1 18 17M10 16h4l-1 6h-2Z',
 wiki:'M2 5l6 14 4-8 4 8 6-14M10 5l2 6 3-6',
 translate:'M2 6h13M8 3v3M5 10l6 6M12 6Q10 14 3 17M12 21l5-12 5 12M14 17h6',
 telegram:'M2 11l20-8-4 18-7-6 4-5-7 4z',
})
