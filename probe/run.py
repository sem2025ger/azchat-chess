import yaml,sys,os,subprocess
wf=yaml.safe_load(open('.github/workflows/prod-db-release.yml'))
name=sys.argv[1]
st=[s for s in wf['jobs']['backup_and_rehearse']['steps'] if s['name']==name]; assert len(st)==1
r=st[0]['run']
if name.startswith('Dump'):
    a='bash "$GITHUB_WORKSPACE/scripts/prod-db/psql.sh" --dump "$flag" "$@" >"$WORK/dump.out" 2>"$WORK/dump.err"'
    assert a in r
    r=r.replace(a,'supabase db dump --db-url postgresql://postgres:postgres@127.0.0.1:54322/postgres "$@" >"$WORK/dump.out" 2>"$WORK/dump.err"')
if name.startswith('Dump') or name.startswith('Guard'):
    g='bash "$GITHUB_WORKSPACE/scripts/prod-db/psql.sh" --guard'; assert g in r
    r=r.replace(g,'true')
env=dict(os.environ); env.update(wf['env'])
sys.exit(subprocess.run(['bash','-e','-c',r],env=env).returncode)
