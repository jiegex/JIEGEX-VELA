export function isCrossOriginUrl(value,origin=globalThis.location?.origin||''){
 try{return new URL(String(value||''),origin||'http://localhost').origin!==origin}catch{return false}
}
export function describeBrowserFetchFailure(error,url,origin=globalThis.location?.origin||''){
 const crossOrigin=isCrossOriginUrl(url,origin)
 const networkLike=error instanceof TypeError||error?.name==='TypeError'||/failed to fetch|networkerror|load failed/i.test(String(error?.message||error||''))
 if(crossOrigin&&networkLike)return '浏览器无法读取该来源的响应（可能是跨域策略或网络访问限制）。这不等于源地址失效；原生端直连能力需在目标设备单独验证。'
 return '浏览器读取来源失败：'+String(error?.message||error||'网络请求异常')+'。请检查网络与来源服务状态。'
}
export function describeBrowserPlaybackFailure({error,url,origin=globalThis.location?.origin||'',status,details}={}){
 if(error?.name==='NotAllowedError')return '浏览器需要用户手动确认播放，请按播放键继续。'
 const crossOrigin=isCrossOriginUrl(url,origin)
 const networkLike=Number(status)===0||Number(error?.code)===2||error instanceof TypeError||error?.name==='TypeError'||/network|loaderror|timeout/i.test(String(details||''))
 if(crossOrigin&&networkLike)return '浏览器无法读取媒体响应（可能是跨域策略或网络访问限制）；不能据此判定源已失效。正在尝试其他线路，原生端直连需在目标设备单独验证。'
 return '浏览器无法解码或读取当前媒体流：'+String(error?.message||details||'媒体请求失败')+'。正在尝试其他线路。'
}
