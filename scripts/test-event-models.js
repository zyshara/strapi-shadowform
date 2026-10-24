const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dod-cms-check-'));
  const project = path.resolve(__dirname, '..');
  for (const name of ['dome-of-doom-show','dome-of-doom-show-page','dome-of-doom-media-item']) fs.cpSync(path.join(project,'src/api',name),path.join(root,'src/api',name),{recursive:true});
  for (const name of ['event-link','lineup-credit','media-placement']) {
    fs.mkdirSync(path.join(root,'src/components/dome-of-doom'),{recursive:true});
    fs.copyFileSync(path.join(project,'src/components/dome-of-doom',name+'.json'),path.join(root,'src/components/dome-of-doom',name+'.json'));
  }
  fs.cpSync(path.join(project,'src/utils'),path.join(root,'src/utils'),{recursive:true});
  fs.copyFileSync(path.join(project,'src/index.js'),path.join(root,'src/index.js'));
  fs.symlinkSync(path.join(project,'node_modules'), path.join(root, 'node_modules'));
  fs.mkdirSync(path.join(root, 'config'));
  fs.mkdirSync(path.join(root, 'public/uploads'), {recursive:true});
  fs.writeFileSync(path.join(root,'package.json'), JSON.stringify({ name:'dod-event-model-check', version:'1.0.0', dependencies:{'@strapi/strapi':'5.51.2'} }));
  fs.writeFileSync(path.join(root,'config/database.js'), `module.exports = { connection: { client: 'sqlite', connection: { filename: '${root}/test.db' }, useNullAsDefault: true } };`);
  fs.writeFileSync(path.join(root,'config/server.js'), `module.exports = { host: '127.0.0.1', port: 0, app: { keys: ['test-key-one','test-key-two'] } };`);
  fs.writeFileSync(path.join(root,'config/admin.js'), `module.exports = { auth: { secret:'test-only-admin-secret' }, apiToken:{salt:'test-only-api-salt'}, transfer:{token:{salt:'test-only-transfer-salt'}}, secrets:{encryptionKey:'test-only-encryption-key-12345678'} };`);
  fs.writeFileSync(path.join(root,'config/plugins.js'), `module.exports = { 'users-permissions': { config: { jwtSecret:'test-only-jwt-secret' } } };`);
  // Relation target from the existing CMS, reduced to the fields used by this test.
  const artist = path.join(root,'src/api/dome-of-doom-artist/content-types/dome-of-doom-artist');fs.mkdirSync(artist,{recursive:true});
  fs.writeFileSync(path.join(artist,'schema.json'),JSON.stringify({kind:'collectionType',collectionName:'test_artists',info:{singularName:'dome-of-doom-artist',pluralName:'dome-of-doom-artists',displayName:'Artist'},attributes:{name:{type:'string'}}}));
  process.env.STRAPI_TELEMETRY_DISABLED='true';
  const {createStrapi}=require('@strapi/strapi');
  let app;
  try {
    app=await createStrapi({ appDir:root, distDir:root }).load();
    const SHOW='api::dome-of-doom-show.dome-of-doom-show', PAGE='api::dome-of-doom-show-page.dome-of-doom-show-page', MEDIA='api::dome-of-doom-media-item.dome-of-doom-media-item';
    const artist=await app.documents('api::dome-of-doom-artist.dome-of-doom-artist').create({data:{name:'Wylie Cable'}});
    const show=await app.documents(SHOW).create({data:{name:'Test overnight show',date:'2023-07-22',end_date:'2023-07-23',start_time:'22:00:00.000',end_time:'04:00:00.000',timezone:'America/Denver',artists:[artist.documentId]}});
    const media=await app.documents(MEDIA).create({data:{title:'Test set',format:'video',category:'live_set',video_url:'https://youtu.be/JEOty6YJ-IQ?si=test',shows:[show.documentId]}});
    if(media.video_url!=='https://www.youtube.com/watch?v=JEOty6YJ-IQ')throw Error('URL normalization failed');
    await app.documents(MEDIA).publish({documentId:media.documentId});
    const page=await app.documents(PAGE).create({data:{slug:'test-event',show:show.documentId,videos:[{media_item:media.documentId}],primary_cta:{label:'Tickets',kind:'tickets',url:'https://example.com/tickets'}}});
    await app.documents(SHOW).publish({documentId:show.documentId});
    await app.documents(PAGE).publish({documentId:page.documentId});
    const populated=await app.documents(SHOW).findOne({documentId:show.documentId,status:'published',populate:['page','artists','media_items']});
    if(populated.page.slug!=='test-event' || populated.artists.length!==1 || populated.media_items.length!==1)throw Error('Relations failed');
    let rejected=false;
    try {await app.documents(SHOW).update({documentId:show.documentId,data:{end_date:'2020-01-01'}});}catch(e){rejected=true;}
    if(!rejected)throw Error('Invalid dates accepted');
    const incomplete=await app.documents(MEDIA).create({data:{title:'Incomplete image draft',format:'image',category:'photograph'}});
    rejected=false;
    try {await app.documents(MEDIA).publish({documentId:incomplete.documentId});}catch(e){rejected=true;}
    if(!rejected)throw Error('Image without upload/alt published');
    const invalidPage=await app.documents(PAGE).create({data:{slug:'wrong-media',show:show.documentId,photos:[{media_item:media.documentId}]}});
    rejected=false;
    try {await app.documents(PAGE).publish({documentId:invalidPage.documentId});}catch(e){rejected=true;}
    if(!rejected)throw Error('Video accepted in photo placements');
    console.log('PASS: isolated SQLite schema boot, draft creation, relation population, URL normalization, publishing, and invalid-date rejection.');
  } finally { if(app)await app.destroy(); fs.rmSync(root,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1;});
