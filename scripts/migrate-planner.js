'use strict';
// Import only the isolated planner tables into an initialized, empty schema.
// Never merge into live records. An exact repeat is a verified no-op.
const SQLite = require('better-sqlite3');
const {Client} = require('pg');
const {isDeepStrictEqual} = require('node:util');
const tables = [
  'sf_accounts','sf_identitys','sf_guilds','sf_characters','sf_memberships','sf_raids','sf_guild_images',
  'sf_identitys_account_lnk','sf_memberships_account_lnk','sf_memberships_guild_lnk',
  'sf_characters_account_lnk','sf_characters_identity_lnk','sf_characters_guild_lnk',
  'sf_raids_guild_lnk','sf_guild_images_guild_lnk'
];
const json = new Set(['roster','leadership','settings','signups']);
function snapshot(file) {
  const db = new SQLite(file,{readonly:true,fileMustExist:true});
  try {
    if (db.pragma('integrity_check',{simple:true})!=='ok' || db.pragma('foreign_key_check').length ||
        db.prepare('select count(*) from sf_accounts_cms_user_lnk').pluck().get())
      throw Error('Snapshot failed validation or contains unrelated CMS links');
    return db.transaction(()=>Object.fromEntries(tables.map(table=>{
      const rows = db.prepare('select * from '+table+' order by id').all();
      for (const row of rows) for (const [key,value] of Object.entries(row)) {
        if (value==null) continue;
        if (['created_by_id','updated_by_id'].includes(key)) throw Error('Snapshot has CMS authors');
        if (key.endsWith('_at')) row[key]=new Date(value);
        if (json.has(key)) row[key]=JSON.parse(value);
        if (['blocked','current'].includes(key)) row[key]=Boolean(value);
      }
      return [table,rows];
    })))();
  } finally { db.close(); }
}

async function migrate(file,connection,apply=false) {
  const data=snapshot(file);
  const client=new Client(connection);
  await client.connect();
  try {
    await client.query('begin');
    await client.query("set local lock_timeout='4s'");
    await client.query('lock table '+tables.join(',')+' in share row exclusive mode');
    const read = async t=>{
      const {rows}=await client.query('select * from '+t+' order by id');
      for (const row of rows) for (const key of json) {
        if (typeof row[key]==='string') row[key]=JSON.parse(row[key]);
      }
      return rows;
    };
    const existing={};
    for (const t of tables) existing[t]=await read(t);
    if (tables.some(t=>existing[t].length)) {
      if (!isDeepStrictEqual(data,existing)) throw Error('Destination already contains different records');
      await client.query('rollback');
      return 'identical';
    }
    for (const table of tables) {
      for (const row of data[table]) {
        const names=Object.keys(row);
        if (!names.every(k=>/^[a-z_]+$/.test(k))) throw Error('Invalid column');
        const columns=names.map(k=>'"'+k+'"').join(',');
        const values=names.map(k=>json.has(k) && row[k]!=null ? JSON.stringify(row[k]) : row[k]);
        await client.query('insert into '+table+' ('+columns+') values ('+names.map((_,i)=>'$'+(i+1)).join(',')+')',values);
      }
      const actual=await read(table);
      if (!isDeepStrictEqual(actual,data[table])) {
        const columns = Object.keys(data[table][0]||{}).filter(k=>actual.some((row,i)=>!isDeepStrictEqual(row[k],data[table][i]?.[k])));
        throw Error('Verification mismatch for '+table+' fields '+columns.join(','));
      }
      if (apply && data[table].length) {
        const next=data[table].at(-1).id+1;
        if (!Number.isSafeInteger(next)) throw Error('Invalid sequence');
        await client.query('alter sequence "' + table + '_id_seq" restart with '+next);
      }
    }
    await client.query(apply?'commit':'rollback');
    return apply?'imported':'verified and rolled back';
  } catch(error) {
    await client.query('rollback');
    throw error;
  } finally { await client.end(); }
}
module.exports={migrate};
if (require.main===module) {
  const url=process.env.SF_IMPORT_DATABASE_URL;
  if (!url || !process.argv[2]) throw Error('Supply a snapshot path and an explicit SF_IMPORT_DATABASE_URL');
  const target=new URL(url);
  if (!['postgres:','postgresql:'].includes(target.protocol) || target.search) throw Error('Use a plain PostgreSQL connection URL');
  migrate(process.argv[2],{connectionString:url,ssl:target.hostname==='127.0.0.1'?false:{rejectUnauthorized:true}},
    process.argv[3]==='--apply' && process.env.SF_IMPORT_CONFIRM===target.hostname)
    .then(console.log).catch(error=>{console.error('Import aborted',error.code || 'validation failed');process.exitCode=1});
}
