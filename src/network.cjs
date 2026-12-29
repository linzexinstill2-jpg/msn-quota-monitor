'use strict';
function proxyFromPac(route){
 const first=String(route||'DIRECT').split(';')[0].trim();
 const match=/^(PROXY|HTTPS|SOCKS5?)\s+([^\s]+)$/i.exec(first);
 if(!match)return null;
 const scheme=match[1].toUpperCase()==='HTTPS'?'https':/^SOCKS/i.test(match[1])?'socks5':'http';
 const url=new URL(scheme+'://'+match[2]);if(url.username||url.password)throw Error('PROXY_CREDENTIALS_UNSUPPORTED');
 return url.href.replace(/\/$/,'');
}
function applyProxy(environment,url){if(!url)return environment;return {...environment,HTTP_PROXY:url,HTTPS_PROXY:url,ALL_PROXY:url,NO_PROXY:'localhost,127.0.0.1,::1'};}
module.exports={proxyFromPac,applyProxy};
