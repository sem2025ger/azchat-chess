'use strict';
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const files=[
  '20261021000000_chessaz_deutsch_community_foundation.sql','20261026140945_schach_treff_challenges.sql',
  '20261026142707_schach_treff_private_rooms.sql','20261026145050_schach_treff_summary_and_challenge_recovery.sql',
  '20261026145100_schach_treff_invite_limits.sql','20261105154705_schach_treff_moderation.sql',
  '20261112050000_schach_treff_v2_reactions_threads_feedback.sql','20261112070000_schach_treff_v2_stage2_dm_positions_results.sql'
];
const sql=name=>readFileSync(join(__dirname,'../../supabase/migrations',name),'utf8');
async function prepareSchachspur(pool){
  await pool.query(`ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username text;
    CREATE SCHEMA IF NOT EXISTS auth;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE SCHEMA IF NOT EXISTS extensions; CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;`);
  for(const name of files)await pool.query(sql(name));
}
async function migrateSchachspur(pool){await pool.query(sql('20261229010000_schachspur_stage1.sql'));}
module.exports={prepareSchachspur,migrateSchachspur};
