'use strict';
const path = require('node:path');
const express = require('express');

// Mount before the shared JSON parser: the Fetch API handler reads the raw body.
module.exports = function mountStudentGrowth(app, {env = process.env, db, store,adminTokens,adminAuth} = {}) {
  const root = path.join(__dirname, '../public/student-growth');
  const publicOrigin = env.SG_PUBLIC_ORIGIN || 'https://fptbnmonitor.online';
  const api = Promise.all([import('./student-growth/api.mjs'),import('./student-growth/database.mjs')]).then(([{createApi},{MySqlStore}]) => createApi({
    ADMIN_TOKEN: env.SG_ADMIN_TOKEN,
    EXTENSION_ORIGINS: env.SG_EXTENSION_ORIGINS
  }, store || new MySqlStore(db),{resolveAdmin:adminTokens?async token=>{
    const session=adminTokens.get(token);if(!session||Date.now()-session.createdAt>=8*3600000)return null;
    const [rows]=await db.query('SELECT id FROM admins WHERE id=? AND is_active=1 LIMIT 1',[session.adminId]);return rows[0]||null;
  }:undefined}));
  const administration=adminAuth?require('./student-growth-admin')(app,{db,adminAuth}):{};
  app.use('/student-growth/api', express.raw({type: () => true, limit: '150kb'}), async (req, res) => {
    try {
      const request = new Request(new URL('/api' + req.url, publicOrigin), {
        method: req.method,
        headers: req.headers,
        ...(!['GET', 'HEAD'].includes(req.method) ? {body: req.body || Buffer.alloc(0)} : {})
      });
      const response = await (await api)(request);
      res.status(response.status).set(Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.status(500).json({error: 'Không thể xử lý yêu cầu Student Growth.'});
    }
  });
  const security = (req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    });
    next();
  };
  app.get(['/student-growth', '/student-growth/'], security, (req, res) => res.sendFile(path.join(root, 'index.html')));
  app.use('/student-growth', security, express.static(root, {index: false, dotfiles: 'deny'}));
  return administration;
};
