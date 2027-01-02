import { useEffect } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { legalOperator, type LegalOperator } from '../legal/operator';
import type { Language } from '../translations';
import './LegalScreen.css';

const germanOnly: Record<Exclude<Language, 'de'>, string> = {
  en: 'This text is available in German only.',
  az: 'Bu mətn yalnız alman dilində mövcuddur.',
  tr: 'Bu metin yalnızca Almanca olarak mevcuttur.',
  ua: 'Цей текст доступний лише німецькою мовою.',
  ru: 'Этот текст доступен только на немецком языке.',
};

const on = (value: unknown) => value === 'true';
// The text names a function only when this build contains it.
const feature = {
  voice: on(import.meta.env.VITE_SCHACH_TREFF_VOICE_REVIEW),
  worldChat: on(import.meta.env.VITE_WORLD_CHAT_ENABLED),
  archive: on(import.meta.env.VITE_SCHACHSPUR),
  tournaments: on(import.meta.env.VITE_TEAM_TOURNAMENTS_ENABLED) || on(import.meta.env.VITE_INDIVIDUAL_TOURNAMENTS_LIVE_ENABLED) || on(import.meta.env.VITE_SPIELTAG_ENABLED),
  players: on(import.meta.env.VITE_SPIELER_V1_ENABLED) || on(import.meta.env.VITE_VORBEREITUNG_ENABLED),
  coach: on(import.meta.env.VITE_AI_COACH_ENABLED),
  organizer: on(import.meta.env.VITE_AI_ORGANIZER_ENABLED),
  accountDeletion: on(import.meta.env.VITE_ACCOUNT_DELETION_ENABLED),
  monitoring: Boolean(import.meta.env.VITE_SENTRY_DSN?.trim()),
};

const ai = feature.coach || feature.organizer;
// Sections 1 to 5 are always there, the next ones depend on this build.
const optional = [feature.tournaments, feature.players, ai];
const no = (position: number) => 6 + optional.slice(0, position).filter(Boolean).length;

function Mail({ operator }: { operator: LegalOperator }) {
  return <a href={'mailto:' + operator.email}>{operator.email}</a>;
}

function Address({ operator }: { operator: LegalOperator }) {
  return <address>{operator.name}<br />{operator.street}<br />{operator.city}<br />Deutschland</address>;
}

function Impressum({ operator }: { operator: LegalOperator }) {
  return <>
    <h1>Impressum</h1>
    <h2>Angaben gemäß § 5 DDG</h2>
    <Address operator={operator} />
    <h2>Kontakt</h2>
    <p>E-Mail: <Mail operator={operator} />{operator.phone && <><br />Telefon: <a href={'tel:' + operator.phone.replace(/[^+\d]/g, '')}>{operator.phone}</a></>}</p>
    <h2>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
    <Address operator={operator} />
    <h2>Kontaktstelle nach Art. 11 und 12 der Verordnung (EU) 2022/2065 (DSA)</h2>
    <p>Behörden sowie Nutzerinnen und Nutzer erreichen uns unter <Mail operator={operator} />. Kontaktsprachen sind Deutsch und Englisch.</p>
    <h2>Rechtswidrige Inhalte melden</h2>
    <p>Hinweise auf rechtswidrige Inhalte in den Chats kannst du an dieselbe E-Mail-Adresse senden. Bitte nenne die genaue Stelle, zum Beispiel Raum, Verfasser und Uhrzeit, und den Grund.</p>
  </>;
}

function Datenschutz({ operator }: { operator: LegalOperator }) {
  return <>
    <h1>Datenschutzerklärung</h1>
    <p>Hier steht, welche personenbezogenen Daten Chessaz.de verarbeitet, wozu und welche Rechte du hast.</p>

    <h2>1. Verantwortlicher</h2>
    <Address operator={operator} />
    <p>E-Mail: <Mail operator={operator} /></p>

    <h2>2. Aufruf der Website</h2>
    <p>Beim Aufruf übermittelt dein Browser technisch notwendige Daten: IP-Adresse, Datum und Uhrzeit, aufgerufene Adresse, Browsertyp und Betriebssystem. Unsere Hosting-Dienstleister verarbeiten sie, um die Seite auszuliefern, und können sie kurzzeitig in Server-Protokollen speichern. Unser Spielserver nutzt die IP-Adresse außerdem im Arbeitsspeicher, um übermäßig viele Anfragen zu begrenzen.</p>
    <p>Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. f DSGVO. Unser berechtigtes Interesse ist der sichere und stabile Betrieb.</p>

    <h2>3. Benutzerkonto</h2>
    <p>Für Online-Partien und die Chats brauchst du ein Konto. Wir verarbeiten dafür:</p>
    <ul>
      <li>deine E-Mail-Adresse und, wenn du eines festlegst, dein Passwort (gespeichert wird nur ein Hash),</li>
      <li>deinen Benutzernamen,</li>
      <li>Profildaten wie Länderkennung, Wertungszahlen und Datum der Registrierung,</li>
      <li>Anmeldedaten wie den Zeitpunkt der letzten Anmeldung.</li>
    </ul>
    <p>Benutzername und Profildaten sind für andere sichtbar, deine E-Mail-Adresse nicht. Wähle einen Benutzernamen ohne deinen echten Namen, wenn du nicht erkannt werden möchtest. Wir senden dir E-Mails nur zur Bestätigung, zur Anmeldung und zum Zurücksetzen des Passworts.</p>
    <p>Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b DSGVO. Ohne E-Mail-Adresse können wir kein Konto anlegen. Anmelden kannst du dich mit deinem Passwort oder über einen Link, den wir dir per E-Mail schicken. Analyse und Spiel gegen den Computer sind ohne Konto möglich; die Stellungen berechnet dabei dein eigenes Gerät.</p>

    <h2>4. Partien</h2>
    <p>Bei Online-Partien speichern wir beide Spieler, die Züge, Bedenkzeiten, Datum und Ergebnis. Beide Spieler können ihre gemeinsamen Partien ansehen.</p>
    <p>Beendete Partien aus der Spielersuche und aus Herausforderungen können auch andere sehen: Mitglieder, mit denen du einen Raum teilst, sehen ihre Anzahl und die letzten Ergebnisse mit Gegner; Ergebnis und Züge einer Herausforderung sehen die Mitglieder des Raums, in dem sie angenommen wurde.{feature.archive && ' Mitglieder, mit denen du einen Raum teilst, können solche Partien außerdem in deinem Partienarchiv ansehen.'} Mit der Einstellung „{feature.archive ? 'Meine Partien vor anderen Spielern verbergen' : 'Meine Partien nicht im Chat zeigen'}“ schaltest du das ab; es genügt, wenn einer der beiden Spieler sie gewählt hat. Partien über einen privaten Link werden dort nicht gezeigt.</p>
    <p>Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b DSGVO, für die Anzeige gegenüber anderen Mitgliedern Art. 6 Abs. 1 Buchst. f DSGVO (Austausch über gespielte Partien).</p>

    <h2>5. Schach-Treff und Nachrichten</h2>
    <p>Wir speichern deine Nachrichten, Reaktionen, Herausforderungen, Raum-Mitgliedschaften, den Lesestand, Blockierungen und Meldungen, jeweils mit Zeitpunkt. Nachrichten in einem Raum sehen dessen Mitglieder{feature.worldChat && ', Nachrichten im World Chat alle angemeldeten Nutzerinnen und Nutzer'}. Direktnachrichten sehen die beiden Beteiligten; sie sind nicht Ende-zu-Ende-verschlüsselt. Gemeldete Inhalte können Moderatoren und der Betreiber prüfen.</p>
    {feature.voice && <p>Sprachanalysen nimmst du selbst auf. Dein Browser fragt vorher nach dem Mikrofon. Wir speichern die Aufnahme und die gezeigten Züge, bis du sie löschst; die Datei wird danach automatisch entfernt. Abspielen können sie die Mitglieder des Raums.</p>}
    <p>Bitte schreibe keine sensiblen Angaben über dich oder andere in die Chats, etwa zur Gesundheit. Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b DSGVO, für Meldungen und Moderation Art. 6 Abs. 1 Buchst. c und f DSGVO (Schutz der Mitglieder und gesetzliche Pflichten).</p>

    {feature.tournaments && <>
      <h2>{no(0)}. Turniere und Mannschaften</h2>
      <p>Für Turniere und Spieltage speichern wir Teilnehmer, Mannschaften, Aufstellungen, Paarungen und Ergebnisse. Namen können auch die Turnierleitung oder der Mannschaftsführer eintragen. Veröffentlichte Turniere sind mit diesen Namen und Ergebnissen für alle sichtbar. Wurdest du eingetragen und möchtest das nicht, schreib uns.</p>
      <p>Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b DSGVO, für Personen ohne Konto Art. 6 Abs. 1 Buchst. f DSGVO (Durchführung und Darstellung des Turniers).</p>
    </>}

    {feature.players && <>
      <h2>{no(1)}. Schachspieler aus öffentlichen Quellen</h2>
      <p>In der Spielersuche und der Vorbereitung zeigen wir auch Personen ohne Konto bei uns: Name, FIDE-ID, Verband, Titel und Wertungszahl sowie veröffentlichte Partien. Die Daten stammen aus der öffentlichen Wertungsliste der FIDE (ratings.fide.com) und aus veröffentlichten Partiesammlungen, etwa den Turnierübertragungen von Lichess. Suchst du nach einem Benutzernamen bei Lichess oder Chess.com, fragt unser Server dessen öffentliche Partien dort ab; deine eigenen Kontodaten übermitteln wir dabei nicht.</p>
      <p>Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. f DSGVO. Unser berechtigtes Interesse und das der Mitglieder ist die Information über veröffentlichte Partien. Wir speichern die Daten, solange sie dafür gebraucht werden, längstens bis zu einem berechtigten Widerspruch. Möchtest du hier nicht erscheinen, schreib uns an <Mail operator={operator} />; ein Konto brauchst du dafür nicht.</p>
    </>}

    {ai && <>
      <h2>{no(2)}. Funktionen mit künstlicher Intelligenz</h2>
      {feature.coach && <p>Der KI-Trainer beantwortet Fragen zu einer Stellung. Nutzt du ihn, übermittelt unser Server deine Frage, den bisherigen Gesprächsverlauf, die Stellung und passende veröffentlichte Partien mit den Namen der Spieler an OpenAI. Lässt du dir eine Antwort vorlesen, wird ihr Text dort in Sprache umgewandelt. Für die Eröffnungsvorbereitung können Zugfolgen ohne Namen an Google (Gemini) übermittelt werden.</p>}
      {feature.organizer && <p>Der Turnierassistent erstellt aus deinen Angaben einen Entwurf. Dazu übermittelt unser Server deine Nachrichten, den Entwurf sowie Name, Zeit und Größe deiner letzten Turniere an OpenAI.</p>}
      <p>Sprichst du eine Frage ein, fragt dein Browser vorher nach dem Mikrofon. Die Aufnahme wird bei OpenAI in Text umgewandelt; wir speichern sie nicht.</p>
      <p>Deinen Benutzernamen, deine E-Mail-Adresse und deine IP-Adresse fügen wir dabei nicht hinzu. Was du selbst schreibst oder sprichst, wird aber mit allen darin enthaltenen Angaben übermittelt, ebenso die Namen deiner Turniere. Nenne dort bitte keine Namen oder andere persönliche Angaben, die nicht nötig sind. OpenAI verwendet Daten aus dieser Schnittstelle nach eigenen Angaben nicht zum Training und kann Anfragen bis zu 30 Tage speichern, um Missbrauch zu erkennen, in Ausnahmefällen länger. Die Funktionen sind freiwillig, ihre Antworten können falsch sein. Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b DSGVO.</p>
    </>}

    <h2>{no(3)}. Speicher in deinem Browser</h2>
    <p>Wir setzen keine Werbe- oder Analyse-Cookies ein. Im Speicher deines Browsers liegen nur Daten, die für von dir gewünschte Funktionen nötig sind: deine Anmeldung, Sprache, Brett, Figuren und Ton, Übungsstände, Entwürfe und kurzzeitig zwischengespeicherte Inhalte. Du kannst sie jederzeit in den Browser-Einstellungen löschen; danach bist du abgemeldet.</p>
    <p>Rechtsgrundlage ist § 25 Abs. 2 Nr. 2 TDDDG, für die weitere Verarbeitung Art. 6 Abs. 1 Buchst. b und f DSGVO.</p>

    <h2>{no(3) + 1}. Dienstleister und Übermittlung in Drittländer</h2>
    <p>Diese Dienstleister verarbeiten Daten in unserem Auftrag (Art. 28 DSGVO):</p>
    <ul>
      <li><strong>Vercel Inc.</strong>, USA: Auslieferung der Website. <a href="https://vercel.com/legal/privacy-policy" rel="noreferrer" target="_blank">Datenschutzhinweise von Vercel</a></li>
      <li><strong>Render Services, Inc.</strong>, USA: Spielserver. <a href="https://render.com/privacy" rel="noreferrer" target="_blank">Datenschutzhinweise von Render</a></li>
      <li><strong>Supabase, Inc.</strong>: Anmeldung, Datenbank, Dateien und Versand der Konto-E-Mails. <a href="https://supabase.com/privacy" rel="noreferrer" target="_blank">Datenschutzhinweise von Supabase</a></li>
      {ai && <li><strong>OpenAI Ireland Ltd.</strong>, Irland, mit Verarbeitung auch in den USA: Antworten und Spracherkennung der KI-Funktionen. <a href="https://openai.com/policies/privacy-policy/" rel="noreferrer" target="_blank">Datenschutzhinweise von OpenAI</a></li>}
      {feature.coach && <li><strong>Google</strong> (Gemini API): Texte zur Eröffnungsvorbereitung aus Zugfolgen ohne Namen. <a href="https://policies.google.com/privacy" rel="noreferrer" target="_blank">Datenschutzhinweise von Google</a></li>}
      {feature.monitoring && <li><strong>Functional Software, Inc. (Sentry)</strong>, USA: technische Fehlerberichte ohne Kontodaten und Inhalte. <a href="https://sentry.io/privacy/" rel="noreferrer" target="_blank">Datenschutzhinweise von Sentry</a></li>}
    </ul>
    <p>Dabei können Daten in den USA und anderen Ländern außerhalb der EU verarbeitet werden. Grundlage sind die Standardvertragsklauseln der EU-Kommission (Art. 46 Abs. 2 Buchst. c DSGVO), die Teil der Verträge zur Auftragsverarbeitung sind. Eine Kopie erhältst du auf Anfrage.</p>
    <p>Wir verkaufen keine Daten. Links zu anderen Websites, etwa zu Vereinen und Verbänden, übermitteln erst Daten, wenn du sie anklickst.</p>

    <h2>{no(3) + 2}. Speicherdauer und Löschung</h2>
    <p>Kontodaten speichern wir, solange dein Konto besteht. Nachrichten bleiben gespeichert, bis du sie löschst oder dein Konto gelöscht wird. {feature.accountDeletion && <>Dein Konto kannst du auf der Seite <Link to="/konto-loeschen">Konto löschen</Link> selbst löschen. </>}{feature.accountDeletion ? 'Oder schreib' : 'Möchtest du dein Konto löschen, schreib'} uns von deiner Konto-E-Mail an <Mail operator={operator} />. Wir löschen dann dein Konto und deine persönlichen Daten, soweit nicht ein Grund aus Art. 17 Abs. 3 DSGVO entgegensteht. Beendete Partien und Turnierergebnisse samt Korrekturprotokoll betreffen auch andere; sie bleiben erhalten, dein Benutzername wird dort durch eine neutrale Bezeichnung ersetzt. Angaben über dich in Texten, die andere weiter nutzen, etwa in Aufstellungen, Notizen oder Namen von Räumen und Turnieren, prüfen und entfernen wir auf deinen Hinweis. Gesetzliche Aufbewahrungspflichten bleiben unberührt. In Sicherungskopien verschwinden gelöschte Daten, sobald die jeweilige Kopie überschrieben wird.</p>

    <h2>{no(3) + 3}. Kinder und Jugendliche</h2>
    <p>Wenn du unter 16 Jahre alt bist, registriere dich bitte nur mit Zustimmung deiner Eltern.</p>

    <h2>{no(3) + 4}. Deine Rechte</h2>
    <p>Du hast das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18) und Datenübertragbarkeit (Art. 20). Eine Einwilligung kannst du jederzeit für die Zukunft widerrufen. Eine E-Mail an <Mail operator={operator} /> genügt.</p>
    <p>Du kannst dich bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO), zum Beispiel bei der Landesbeauftragten für Datenschutz und Informationsfreiheit Nordrhein-Westfalen, Kavalleriestraße 2-4, 40213 Düsseldorf, <a href="https://www.ldi.nrw.de/" rel="noreferrer" target="_blank">www.ldi.nrw.de</a>.</p>
    <section className="legal-objection">
      <h2>Widerspruchsrecht (Art. 21 DSGVO)</h2>
      <p>Soweit wir Daten auf Grundlage von Art. 6 Abs. 1 Buchst. f DSGVO verarbeiten, kannst du aus Gründen, die sich aus deiner besonderen Situation ergeben, jederzeit widersprechen. Wir verarbeiten die Daten dann nicht mehr, es sei denn, es gibt zwingende schutzwürdige Gründe oder die Verarbeitung dient der Geltendmachung, Ausübung oder Verteidigung von Rechtsansprüchen.</p>
    </section>
    <p>Eine automatisierte Entscheidung im Sinne von Art. 22 DSGVO findet nicht statt.</p>
    <p>Stand: Dezember 2026</p>
  </>;
}

export default function LegalScreen({ page }: { page: 'impressum' | 'datenschutz' }) {
  const { language } = useLanguage();
  useEffect(() => {
    const previous = document.title;
    document.title = (page === 'impressum' ? 'Impressum' : 'Datenschutzerklärung') + ' – Chessaz.de';
    return () => { document.title = previous; };
  }, [page]);
  if (!legalOperator) return <Navigate to="/home" replace />;
  return <article className="legal-page" lang="de" data-legal-page={page}>
    {language !== 'de' && <p className="legal-note" lang={language === 'ua' ? 'uk' : language}>{germanOnly[language]}</p>}
    {page === 'impressum' ? <Impressum operator={legalOperator} /> : <Datenschutz operator={legalOperator} />}
    <p>{page === 'impressum' ? <Link to="/datenschutz">Datenschutzerklärung</Link> : <Link to="/impressum">Impressum</Link>}</p>
  </article>;
}
