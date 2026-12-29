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
  accountDeletion: on(import.meta.env.VITE_ACCOUNT_DELETION_ENABLED),
  monitoring: Boolean(import.meta.env.VITE_SENTRY_DSN?.trim()),
};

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
      <li>E-Mail-Adresse und Passwort (das Passwort wird nur als Hash gespeichert),</li>
      <li>den von dir gewählten Benutzernamen,</li>
      <li>Profildaten wie Länderkennung, Wertungszahlen und Datum der Registrierung,</li>
      <li>Anmeldedaten wie den Zeitpunkt der letzten Anmeldung.</li>
    </ul>
    <p>Benutzername und Profildaten sind für andere sichtbar, deine E-Mail-Adresse nicht. Wähle einen Benutzernamen ohne deinen echten Namen, wenn du nicht erkannt werden möchtest. Wir senden dir E-Mails nur zur Bestätigung, zur Anmeldung und zum Zurücksetzen des Passworts.</p>
    <p>Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b DSGVO. Ohne E-Mail-Adresse, Passwort und Benutzernamen können wir kein Konto anlegen. Analyse und Spiel gegen den Computer sind ohne Konto möglich; die Stellungen berechnet dabei dein eigenes Gerät.</p>

    <h2>4. Partien</h2>
    <p>Bei Online-Partien speichern wir beide Spieler, die Züge, Bedenkzeiten, Datum und Ergebnis. Beide Spieler können ihre gemeinsamen Partien ansehen.{feature.archive && ' Beendete Partien aus der Spielersuche und Herausforderungen sind außerdem für andere angemeldete Mitglieder sichtbar. Das kannst du mit „Meine Partien vor anderen Spielern verbergen“ abschalten; Partien über einen privaten Link werden dort nicht gezeigt.'}</p>
    <p>Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b DSGVO{feature.archive && ', für die Anzeige gegenüber anderen Mitgliedern Art. 6 Abs. 1 Buchst. f DSGVO (Austausch über gespielte Partien)'}.</p>

    <h2>5. Schach-Treff und Nachrichten</h2>
    <p>Wir speichern deine Nachrichten, Reaktionen, Herausforderungen, Raum-Mitgliedschaften, den Lesestand, Blockierungen und Meldungen, jeweils mit Zeitpunkt. Nachrichten in einem Raum sehen dessen Mitglieder{feature.worldChat && ', Nachrichten im World Chat alle angemeldeten Nutzerinnen und Nutzer'}. Direktnachrichten sehen die beiden Beteiligten; sie sind nicht Ende-zu-Ende-verschlüsselt. Gemeldete Inhalte können Moderatoren und der Betreiber prüfen.</p>
    {feature.voice && <p>Sprachanalysen nimmst du selbst auf. Dein Browser fragt vorher nach dem Mikrofon. Wir speichern die Aufnahme und die gezeigten Züge, bis du sie löschst; abspielen können sie die Mitglieder des Raums.</p>}
    <p>Bitte schreibe keine sensiblen Angaben über dich oder andere in die Chats, etwa zur Gesundheit. Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b DSGVO, für Meldungen und Moderation Art. 6 Abs. 1 Buchst. c und f DSGVO (Schutz der Mitglieder und gesetzliche Pflichten).</p>

    {feature.tournaments && <>
      <h2>6. Turniere und Mannschaften</h2>
      <p>Für Turniere und Spieltage speichern wir Teilnehmer, Mannschaften, Aufstellungen, Paarungen und Ergebnisse. Namen können auch die Turnierleitung oder der Mannschaftsführer eintragen. Veröffentlichte Turniere sind mit diesen Namen und Ergebnissen für alle sichtbar. Wurdest du eingetragen und möchtest das nicht, schreib uns.</p>
      <p>Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b DSGVO, für Personen ohne Konto Art. 6 Abs. 1 Buchst. f DSGVO (Durchführung und Darstellung des Turniers).</p>
    </>}

    <h2>{feature.tournaments ? 7 : 6}. Speicher in deinem Browser</h2>
    <p>Wir setzen keine Werbe- oder Analyse-Cookies ein. Im Speicher deines Browsers liegen nur Daten, die für von dir gewünschte Funktionen nötig sind: deine Anmeldung, Sprache, Brett, Figuren und Ton, Übungsstände, Entwürfe und kurzzeitig zwischengespeicherte Inhalte. Du kannst sie jederzeit in den Browser-Einstellungen löschen; danach bist du abgemeldet.</p>
    <p>Rechtsgrundlage ist § 25 Abs. 2 Nr. 2 TDDDG, für die weitere Verarbeitung Art. 6 Abs. 1 Buchst. b und f DSGVO.</p>

    <h2>{feature.tournaments ? 8 : 7}. Dienstleister und Übermittlung in Drittländer</h2>
    <p>Diese Dienstleister verarbeiten Daten in unserem Auftrag (Art. 28 DSGVO):</p>
    <ul>
      <li><strong>Vercel Inc.</strong>, USA: Auslieferung der Website. <a href="https://vercel.com/legal/privacy-policy" rel="noreferrer" target="_blank">Datenschutzhinweise von Vercel</a></li>
      <li><strong>Render Services, Inc.</strong>, USA: Spielserver. <a href="https://render.com/privacy" rel="noreferrer" target="_blank">Datenschutzhinweise von Render</a></li>
      <li><strong>Supabase, Inc.</strong>: Anmeldung, Datenbank, Dateien und Versand der Konto-E-Mails. <a href="https://supabase.com/privacy" rel="noreferrer" target="_blank">Datenschutzhinweise von Supabase</a></li>
      {feature.monitoring && <li><strong>Functional Software, Inc. (Sentry)</strong>, USA: technische Fehlerberichte ohne Kontodaten und Inhalte. <a href="https://sentry.io/privacy/" rel="noreferrer" target="_blank">Datenschutzhinweise von Sentry</a></li>}
    </ul>
    <p>Dabei können Daten in den USA und anderen Ländern außerhalb der EU verarbeitet werden. Grundlage sind die Standardvertragsklauseln der EU-Kommission (Art. 46 Abs. 2 Buchst. c DSGVO), die Teil der Verträge zur Auftragsverarbeitung sind. Eine Kopie erhältst du auf Anfrage.</p>
    <p>Wir verkaufen keine Daten. Links zu anderen Websites, etwa zu Vereinen und Verbänden, übermitteln erst Daten, wenn du sie anklickst.</p>

    <h2>{feature.tournaments ? 9 : 8}. Speicherdauer und Löschung</h2>
    <p>Kontodaten speichern wir, solange dein Konto besteht. Nachrichten bleiben gespeichert, bis du sie löschst oder dein Konto gelöscht wird. {feature.accountDeletion && <>Dein Konto kannst du auf der Seite <Link to="/konto-loeschen">Konto löschen</Link> selbst löschen. </>}{feature.accountDeletion ? 'Oder schreib' : 'Möchtest du dein Konto löschen, schreib'} uns von deiner Konto-E-Mail an <Mail operator={operator} />. Wir löschen dann deine Daten. Beendete Partien betreffen auch deine Gegner; sie können ohne Bezug zu dir erhalten bleiben. Gesetzliche Aufbewahrungspflichten bleiben unberührt. In Sicherungskopien verschwinden gelöschte Daten, sobald die jeweilige Kopie überschrieben wird.</p>

    <h2>{feature.tournaments ? 10 : 9}. Kinder und Jugendliche</h2>
    <p>Wenn du unter 16 Jahre alt bist, registriere dich bitte nur mit Zustimmung deiner Eltern.</p>

    <h2>{feature.tournaments ? 11 : 10}. Deine Rechte</h2>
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
