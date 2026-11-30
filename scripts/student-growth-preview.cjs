'use strict';
// Local UI preview: never loads production environment or real student records.
const express=require('express');
const app=express();
require('../lib/student-growth')(app,{env:{SG_PUBLIC_ORIGIN:'http://127.0.0.1:8791'}});
app.use('/assets',express.static(require('node:path').join(__dirname,'../public/assets')));
const port=Number(process.argv[2]||8791);
app.listen(port,'127.0.0.1',()=>console.log('Student Growth preview: http://127.0.0.1:'+port+'/student-growth'));
