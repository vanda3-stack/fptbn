(function(root){
  'use strict';
  function normalize(value){
    const url=new URL(value);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||!['/','/student-growth','/student-growth/'].includes(url.pathname))throw new Error('Nhập địa chỉ HTTPS gốc hoặc địa chỉ kết thúc bằng /student-growth.');
    const monitor=['fptbnmonitor.online','www.fptbnmonitor.online'].includes(url.hostname);
    return {origin:url.origin,baseUrl:url.origin+(monitor||url.pathname!=='/'?'/student-growth':'')};
  }
  const address={normalize};if(typeof module!=='undefined'&&module.exports)module.exports=address;root.SGServerAddress=address;
})(globalThis);
