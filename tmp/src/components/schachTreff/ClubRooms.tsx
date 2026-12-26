import { moderationEnabled, UnreadBadge } from './unread';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../services/supabase';
import { useSchachTreffCopy } from './copy';
import { useAuth } from '../../context/AuthContext';
import { LockKeyhole } from 'lucide-react';
import { roomDisplayLabel } from './roomIdentity';
type Room = { id: string; name: string };
type RoomListState = { owner: string; phase: 'loading'|'ready'|'failed'|'unavailable'; rooms: Room[]; available: boolean };

// Keep the small membership list ready in this screen, never on disk or across accounts.
export function useMobileClubRoomList(owner: string | null) {
  const [state,setState]=useState<RoomListState|null>(null);
  const liveOwner=useRef<string|null>(null);
  const readAbort=useRef<AbortController|null>(null);
  const reload=useCallback(async () => {
    if (!owner || liveOwner.current !== owner) return;
    readAbort.current?.abort();
    const controller=new AbortController();
    readAbort.current=controller;
    setState(previous => previous?.owner===owner && previous.available
      ? previous : {owner,phase:'loading',rooms:[],available:false});
    const timeout=window.setTimeout(() => controller.abort(), 7000);
    const isCurrent=() => liveOwner.current===owner && readAbort.current===controller;
    const fail=() => setState(previous => previous?.owner===owner
      ? {...previous,phase:'failed'} : {owner,phase:'failed',rooms:[],available:false});
    try {
      const result=await supabase.from('chess_clubs').select('id,name').eq('kind','room').order('created_at').abortSignal(controller.signal);
      if (!isCurrent()) return;
      if (result.error) {
        if (['42703','PGRST204','PGRST205'].includes(result.error.code)) {
          setState({owner,phase:'unavailable',rooms:[],available:false});
        } else fail();
      } else setState({owner,phase:'ready',rooms:result.data as Room[],available:true});
    } catch {
      if (isCurrent()) fail();
    } finally {
      window.clearTimeout(timeout);
      if (readAbort.current===controller) readAbort.current=null;
    }
  },[owner]);
  useEffect(() => {
    liveOwner.current=owner;
    void reload();
    return () => { liveOwner.current=null; readAbort.current?.abort(); readAbort.current=null; };
  },[owner,reload]);
  const current=state?.owner===owner ? state : null;
  return {rooms:current?.rooms??[],available:current?.available??false,phase:current?.phase??'loading',reload};
}

export default function ClubRooms({ currentClubId, heading, showHeading = true, mobileList, mobileForm }: { currentClubId: string | null; heading?: string; showHeading?: boolean; mobileList?: ReturnType<typeof useMobileClubRoomList>; mobileForm?: { open: boolean; setOpen: (open: boolean) => void } }) {
  const t=useSchachTreffCopy();
  const {user}=useAuth();
  const [desktopRooms,setRooms]=useState<Room[]>([]), [desktopAvailable,setAvailable]=useState(false);
  const [name,setName]=useState(''), [desktopForm,setDesktopForm]=useState(false), [busy,setBusy]=useState(false), [error,setError]=useState('');
  const [link,setLink]=useState(''), [copied,setCopied]=useState(false);
  const warned=useRef(false), requestVersion=useRef(0);
  const mobilePicker=Boolean(mobileList);
  const form=mobileForm?.open ?? desktopForm;
  const setForm=mobileForm?.setOpen ?? setDesktopForm;
  const rooms=mobileList?.rooms??desktopRooms;
  const available=mobileList?.available??desktopAvailable;
  const loadDesktop=useCallback(async () => {
    const version=++requestVersion.current;
    if (!user) { setAvailable(false); setRooms([]); setError(''); return; }
    const result=await supabase.from('chess_clubs').select('id,name').eq('kind','room').order('created_at');
    if (version !== requestVersion.current) return;
    if (result.error) {
      if (['42703','PGRST204','PGRST205'].includes(result.error.code)) {
        if (!warned.current) { warned.current=true; console.warn('Schach-Treff rooms unavailable:',result.error.code); }
      } else setError(t.error);
      setAvailable(false); return;
    }
    setAvailable(true); setRooms(result.data as Room[]);
  },[user]);
  useEffect(() => {
    if (mobilePicker) return;
    void loadDesktop();
    return () => { requestVersion.current++; };
  },[loadDesktop,mobilePicker]);
  const load=mobileList?.reload??loadDesktop;
  async function create() {
    if (busy || name.trim().length<3) return;
    setBusy(true); setError(''); setLink('');
    try {
      const room=await supabase.rpc('create_club_room',{p_name:name.trim()});
      if (room.error) throw room.error;
      await load(); setForm(false); setName('');
      const invite=await supabase.rpc('create_club_invite',{p_club_id:room.data});
      if (invite.error) throw invite.error;
      setLink(window.location.origin+'/schach-treff/einladung/'+invite.data); setCopied(false);
    } catch (e) { setError(t.roomErrors[(e as {message?:string}).message as keyof typeof t.roomErrors] ?? t.error); }
    finally { setBusy(false); }
  }
  const loading=mobileList?.phase==='loading';
  const readFailed=mobileList?.phase==='failed';
  if (!user || (!available && !error && !loading && !readFailed)) return null;
  return <div className="st-room-list">{(available || mobilePicker) && showHeading && <h2 className="st-club-heading"><LockKeyhole size={16} aria-hidden="true" /><span>{heading ?? t.clubs}</span></h2>}
    {loading && <p role="status">{t.loading}</p>}
    {readFailed && <div role="alert"><p>{t.roomListError}</p><button type="button" className="st-create-room" onClick={() => void load()}>{t.retryRoomList}</button></div>}
    {rooms.map(room => {
      const label=roomDisplayLabel(room,rooms);
      const marker=label.slice(room.name.length);
      return <a key={room.id} href={'/chat?club='+room.id} aria-current={currentClubId===room.id ? 'page' : undefined}>
        {mobilePicker ? <span className="st-mobile-club-name">{room.name}{marker && <small>{marker}</small>}</span> : label}
        {moderationEnabled && <UnreadBadge clubId={room.id} />}
      </a>;
    })}
    {available && rooms.length === 0 && <p className="st-club-empty">{t.clubEmpty}</p>}
    {available && <button type="button" className="st-create-room" onClick={() => setForm(!form)}>{t.createClub}</button>}
    {form && (mobilePicker ? <form className="st-mobile-club-create" autoComplete="off" onSubmit={event => { event.preventDefault(); void create(); }}>
      <label>{t.clubName}<textarea name="club-title" rows={1} value={name} autoComplete="off" inputMode="text" enterKeyHint="done"
        onChange={event => setName(event.target.value.replace(/[\r\n]/g, ' '))} minLength={3} maxLength={60} required
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          event.currentTarget.blur();
        }} /></label>
      <div className="st-mobile-club-create-actions">
        <button type="submit" disabled={busy || name.trim().length<3}>{t.createRoom}</button>
        <button type="button" disabled={busy} onClick={() => setForm(false)}>{t.cancel}</button>
      </div>
    </form> : <form onSubmit={event => { event.preventDefault(); void create(); }}><label>{t.clubName}<input value={name} onChange={event => setName(event.target.value)} minLength={3} maxLength={60} required /></label><button disabled={busy}>{t.createRoom}</button><button type="button" onClick={() => setForm(false)}>{t.cancel}</button></form>)}
    {link && <div><p>{t.inviteReady}</p><button type="button" onClick={() => { void navigator.clipboard.writeText(link).then(() => setCopied(true),() => setError(t.error)); }}>{copied ? t.linkCopied : t.copyLink}</button><input aria-label={t.inviteLink} value={link} readOnly /></div>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
export function RoomTitle({ clubId, fallback, viewerId }: { clubId: string | null; fallback?: string; viewerId?: string | null }) {
  const t=useSchachTreffCopy();
  const [room,setRoom]=useState<{id:string;name:string}|null>(null);
  useEffect(() => {
    if (!clubId || viewerId === null) return;
    let current=true;
    // Use the same membership-filtered room list as the sidebar, so identical
    // names receive the same stable marker in the header and the room list.
    void supabase.from('chess_clubs').select('id,name').eq('kind','room').order('created_at').then(result => {
      if (!current) return;
      const rooms=(result.data ?? []) as Room[];
      const selected=rooms.find(item => item.id === clubId);
      if (!result.error && selected) {
        setRoom({id:clubId,name:roomDisplayLabel(selected,rooms)});
      } else {
        // Preserve the previous direct lookup for rooms outside this listing.
        void supabase.from('chess_clubs').select('name').eq('id',clubId).maybeSingle().then(fallback => {
          if (current && !fallback.error && fallback.data) setRoom({id:clubId,name:fallback.data.name});
        });
      }
    });
    return () => { current=false; };
  },[clubId,viewerId]);
  return <>{viewerId !== null && room?.id===clubId ? room.name : (fallback ?? t.general)}</>;
}
