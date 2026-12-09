import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Prüfung eines Ausgabenvorschlags',
  'family.recovery.domain.fx': 'Ausgabe in anderer Währung',
  'family.recovery.domain.fxReview': 'Prüfung einer Ausgabe in anderer Währung',
  'family.recovery.domain.receiptReview': 'Prüfung eines Belegvorschlags',
  'family.recovery.domain.bundle': 'Ausgabe mit Belegen',
  'family.recovery.domain.bundleReview': 'Prüfung einer Ausgabe mit Belegen',
  'family.recovery.domain.nameSubject': 'Ursprüngliche Anfrage · {subject}',
  'family.recovery.domain.checkSubject': 'Ursprüngliches Ergebnis prüfen: {subject}',
  'family.recovery.domain.retrySubject': 'Ursprüngliche Anfrage wiederholen: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Ursprünglichen Abbruch wiederholen: {subject}',
  'family.recovery.domain.cancelSubject': 'Ursprüngliche Anfrage abbrechen: {subject}…',
  'family.recovery.domain.decisionSubject': 'Entscheidung zur ursprünglichen Anfrage: {subject}',
  'family.recovery.domain.confirmedSubject': 'Ergebnis bestätigt: {subject}. Die aktuelle Reise wird geladen…',
  'family.recovery.domain.cancelledSubject':
    'Ursprüngliche Anfrage abgebrochen: {subject}. Die aktuelle Reise wird geladen…',
  'family.recovery.domain.reviewCancelled':
    'Dein Prüfversuch wurde abgebrochen. Der Vorschlag bleibt verfügbar. Die aktuelle Reise wird geladen…',
  'family.recovery.domain.reviewApproved':
    'Vorschlagsprüfung bestätigt (genehmigt): {subject}. Die aktuelle Reise wird geladen…',
  'family.recovery.domain.reviewRejected':
    'Vorschlagsprüfung bestätigt (abgelehnt): {subject}. Die aktuelle Reise wird geladen…',
  'family.recovery.domain.oldSession':
    'Diese Anmeldung kann die ursprüngliche Anfrage prüfen oder abbrechen. Erneutes Senden erfordert die ursprüngliche Anmeldung und freigegebene Schreibvorgänge.',
  'family.recovery.domain.expenseReviewHelp':
    'Ist diese Prüfung bereits abgeschlossen, bleibt ihre Entscheidung bestehen. Andernfalls wird nur dein Prüfversuch abgebrochen; der Vorschlag bleibt verfügbar.',
  'family.recovery.domain.expenseChangeHelp':
    'Diese Ausgabenänderung abbrechen oder ihren offenen Vorschlag zurückziehen? Eine abgeschlossene Ausgabe bleibt gespeichert. Das Original bleibt zum Export erhalten.',
  'family.recovery.domain.reviewHelp':
    'Deinen Prüfversuch abbrechen? Eine abgeschlossene Entscheidung bleibt bestehen und der Vorschlag des Verfassers bleibt unabhängig.',
  'family.recovery.domain.fxChangeHelp':
    'Diese Fremdwährungsänderung abbrechen oder ihren offenen Vorschlag zurückziehen? Eine abgeschlossene Ausgabe und ihre Belege bleiben gespeichert.',
  'family.recovery.domain.bundleChangeHelp':
    'Diese Änderung von Ausgabe und Belegen abbrechen oder ihren offenen Vorschlag zurückziehen? Eine abgeschlossene Ausgabe und ihre Belege bleiben gespeichert.',
  'family.recovery.domain.receiptChangeHelp':
    'Diese Belegänderung abbrechen oder ihren offenen Vorschlag zurückziehen? Ein abgeschlossener Anhang bleibt gespeichert.',
  'family.recovery.domain.paymentCancelHelp':
    'Diese Anfrage abbrechen? Eine abgeschlossene Zahlung, ein Vorschlag oder eine Entscheidung bleiben gespeichert. Das Zurückziehen eines gespeicherten Vorschlags ist eine separate Aktion.',
  'family.recovery.domain.paymentProposed':
    'Vorschlag zur Prüfung gespeichert: {subject}. Die aktuellen Salden wurden aktualisiert.',
  'family.recovery.domain.paymentSuperseded':
    'Diese Anfrage hat den Vorschlag nicht entschieden. Die aktuellen Salden wurden aktualisiert.',
  'family.recovery.domain.paymentApproved': 'Vorschlag genehmigt: {subject}. Die aktuellen Salden wurden aktualisiert.',
  'family.recovery.domain.paymentRejected': 'Vorschlag abgelehnt: {subject}. Die aktuellen Salden wurden aktualisiert.',
  'family.recovery.domain.paymentWithdrawn':
    'Vorschlag zurückgezogen: {subject}. Die aktuellen Salden wurden aktualisiert.',
  'family.recovery.domain.paymentCancelled':
    'Ursprüngliche Anfrage abgebrochen: {subject}. Die aktuellen Salden wurden aktualisiert.',
  'family.recovery.domain.paymentConfirmed': 'Ergebnis bestätigt: {subject}. Die aktuellen Salden wurden aktualisiert.',
  'family.recovery.domain.packingTitle': 'Entscheidungen zur Packlistenwiederherstellung',
  'family.recovery.domain.cancelBagQuestion': 'Diese gespeicherte Taschenänderung abbrechen?',
  'family.recovery.domain.cancelRestoreQuestion': 'Diesen gespeicherten Wiederherstellungsversuch abbrechen?',
  'family.recovery.domain.bagCancelled':
    'Die gespeicherte Taschenänderung wurde abgebrochen. Das Original bleibt zum Export erhalten.',
  'family.recovery.domain.restoreCancelled':
    'Diese gespeicherte Wiederherstellung wurde abgebrochen. Das Original bleibt zum Export erhalten.',
  'family.recovery.domain.bagCommitted':
    'Die frühere Taschenänderung wurde bereits ausgeführt. Lade die Reise neu, um den aktuellen Stand zu sehen.',
  'family.recovery.domain.restoreCommitted':
    'Die frühere Wiederherstellung wurde bereits ausgeführt. Lade die Reise neu, um den aktuellen Stand zu sehen.',
  'family.recovery.domain.findParent': 'Übergeordnete Tasche suchen',
  'family.recovery.domain.noParent':
    'Keine gelöschte übergeordnete Tasche muss wiederhergestellt werden. Der gespeicherte Versuch bleibt unverändert.',
  'family.recovery.domain.parentQuestion': 'Übergeordnete Tasche {name} wiederherstellen?',
  'family.recovery.domain.parentRestore': 'Übergeordnete Tasche wiederherstellen',
  'family.recovery.domain.childCommitted': 'Die gespeicherte Wiederherstellung wurde bereits ausgeführt.',
  'family.recovery.domain.parentRestored':
    'Übergeordnete Tasche wiederhergestellt. Die verbleibende gespeicherte Wiederherstellung bleibt unverändert.',
  'family.recovery.domain.parentUnknown':
    'Die Wiederherstellung der übergeordneten Tasche ist ungeklärt; behalte den ursprünglichen Versuch.',
  'family.recovery.domain.cancelBagRestore': 'Gespeicherte Taschenwiederherstellung abbrechen',
  'family.recovery.domain.cancelListRestore': 'Gespeicherte Listenwiederherstellung abbrechen',
  'family.recovery.domain.cancelBagChange': 'Gespeicherte Taschenänderung abbrechen',
  'family.recovery.domain.cancelItemRestore': 'Gespeicherte Artikelwiederherstellung abbrechen',
  'family.recovery.domain.newQuestion': 'Eine neue Wiederherstellung mit der aktuellen Reise versuchen?',
  'family.recovery.domain.prepareNew': 'Neue Wiederherstellung vorbereiten',
  'family.recovery.domain.prepareNewList': 'Neue Wiederherstellung vorbereiten · Liste',
  'family.recovery.domain.prepareNewBag': 'Neue Wiederherstellung vorbereiten · Tasche',
  'family.recovery.domain.prepareNewItem': 'Neue Wiederherstellung vorbereiten · Artikel',
  'family.recovery.domain.more': 'Weitere gespeicherte Wiederherstellungen',
  'family.recovery.domain.exportHelp': 'Der ursprünglich gespeicherte Versuch bleibt zum Export verfügbar.',
  'family.recovery.domain.keep': 'Aktuellen Versuch beibehalten',
  'family.recovery.domain.refresh': 'Reise aktualisieren',

  'family.recovery.title': 'Gespeicherte Arbeit wiederherstellen',
  'family.recovery.original': 'Ursprünglich gespeicherte Arbeit',
  'family.recovery.check': 'Ursprüngliches Speichern prüfen',
  'family.recovery.retry': 'Ursprüngliches Speichern wiederholen',
  'family.recovery.retryCancel': 'Ursprünglichen Abbruch wiederholen',
  'family.recovery.inspect': 'Aufbewahrte Arbeit prüfen',
  'family.recovery.notRetryable':
    'Diese Arbeit kann hier nicht erneut versucht werden. Exportiere sie oder öffne die Offline-Einstellungen; nichts wurde entfernt.',
  'family.recovery.unknownSave':
    'Das ursprüngliche Speichern ist noch ungeklärt und unverändert aufbewahrt. Ein erneuter Versuch sendet denselben ursprünglichen Befehl.',
  'family.recovery.unknownCancel':
    'Der Abbruch ist noch ungeklärt. Das Original bleibt aufbewahrt; ein erneuter Versuch wiederholt denselben Abbruch.',
  'family.recovery.actionFailed':
    'Diese Wiederherstellungsaktion konnte nicht bestätigt werden. Prüfe oder exportiere das gespeicherte Original vor einem neuen Versuch.',
  'family.recovery.proposed': 'Der Vorschlag ist zur Prüfung gespeichert. Die aktuelle Reise wird geladen…',
  'family.recovery.rejected': 'Der Vorschlag wurde abgelehnt. Die aktuelle Reise wird geladen…',
  'family.recovery.superseded':
    'Dieser Prüfversuch hat den Vorschlag nicht entschieden. Der aktuelle Stand wird geladen…',
  'family.recovery.committed': 'Das ursprüngliche Speichern ist bestätigt. Die aktuelle Reise wird geladen…',
  'family.recovery.cancelBooking':
    'Das ursprüngliche Speichern der Buchung wurde abgebrochen und archiviert. Die aktuelle Reise wird geladen…',
  'family.recovery.cancelPlanner':
    'Das ursprüngliche Speichern des Orts oder Besuchs wurde abgebrochen und archiviert. Die aktuelle Reise wird geladen…',
  'family.recovery.cancelRestore':
    'Die ursprüngliche Wiederherstellung wurde abgebrochen und archiviert. Die aktuelle Reise wird geladen…',
  'family.recovery.cancelStay':
    'Die ursprüngliche Unterkunftsänderung wurde abgebrochen. Die aktuelle Reise wird geladen…',
  'family.recovery.cancelPacking':
    'Die gespeicherte Taschenänderung wurde abgebrochen und archiviert. Die aktuelle Reise wird geladen…',
  'family.recovery.draftCancelled': 'Der Entwurf wurde lokal verworfen. Seine ursprünglichen Belege bleiben erhalten.',
  'family.recovery.bookingDecision': 'Entscheidung zum ursprünglichen Speichern der Buchung',
  'family.recovery.plannerDecision': 'Entscheidung zum ursprünglichen Speichern des Orts',
  'family.recovery.cancelBookingSave': 'Ursprüngliches Speichern der Buchung abbrechen…',
  'family.recovery.cancelPlannerSave': 'Ursprüngliches Speichern im Planer abbrechen…',
  'family.recovery.bookingCancelHelp':
    'Dieses ursprüngliche Speichern der Buchung abbrechen? Bereits Gespeichertes bleibt gespeichert. Das Original bleibt zum Export erhalten. Nach dem Neuladen der Reise muss ein korrigiertes Speichern separat gestartet werden.',
  'family.recovery.plannerCancelHelp':
    'Dieses ursprüngliche Speichern des Orts oder Besuchs abbrechen? Bereits Gespeichertes bleibt gespeichert. Das Original bleibt zum Export erhalten. Nach dem Neuladen der Reise muss ein korrigiertes Speichern separat gestartet werden.',
  'family.recovery.confirmTitle': 'Abbruch des ursprünglichen Speicherns bestätigen',
  'family.recovery.keep': 'Ursprüngliches Speichern beibehalten',
  'family.recovery.confirm': 'Abbruch bestätigen',

  'common.save': 'Speichern',
  'common.showMore': 'Mehr anzeigen',
  'common.showLess': 'Weniger anzeigen',
  'common.cancel': 'Abbrechen',
  'common.clear': 'Löschen',
  'common.delete': 'Löschen',
  'common.preview': 'Vorschau',
  'common.edit': 'Bearbeiten',
  'common.add': 'Hinzufügen',
  'common.loading': 'Laden...',
  'common.import': 'Importieren',
  'common.select': 'Auswählen',
  'common.selectAll': 'Alle auswählen',
  'common.deselectAll': 'Alle abwählen',
  'common.error': 'Fehler',
  'common.unknownError': 'Unbekannter Fehler',
  'common.tooManyAttempts': 'Zu viele Versuche. Bitte versuchen Sie es später erneut.',
  'common.back': 'Zurück',
  'common.all': 'Alle',
  'common.close': 'Schließen',
  'common.open': 'Öffnen',
  'common.upload': 'Hochladen',
  'common.search': 'Suchen',
  'common.confirm': 'Bestätigen',
  'common.ok': 'OK',
  'common.yes': 'Ja',
  'common.no': 'Nein',
  'common.or': 'oder',
  'common.none': 'Keine',
  'common.date': 'Datum',
  'common.rename': 'Umbenennen',
  'common.discardChanges': 'Änderungen verwerfen',
  'common.discard': 'Verwerfen',
  'common.name': 'Name',
  'common.email': 'E-Mail',
  'common.password': 'Passwort',
  'common.saving': 'Speichern...',
  'common.expand': 'Erweitern',
  'common.collapse': 'Einklappen',
  'common.justNow': 'gerade eben',
  'common.hoursAgo': 'vor {count}h',
  'common.daysAgo': 'vor {count}T',
  'common.saved': 'Gespeichert',
  'common.update': 'Aktualisieren',
  'common.change': 'Ändern',
  'common.uploading': 'Hochladen…',
  'common.backToPlanning': 'Zurück zur Planung',
  'common.reset': 'Zurücksetzen',
  'common.copy': 'Kopieren',
  'common.copied': 'Kopiert',
  'common.datepicker.prevMonth': 'Vormonat',
  'common.datepicker.nextMonth': 'Nächster Monat',
  'common.datepicker.prevYear': 'Vorjahr',
  'common.datepicker.nextYear': 'Nächstes Jahr',
  'common.datepicker.prevYears': 'Vorherige Jahre',
  'common.datepicker.nextYears': 'Nächste Jahre',
  'common.datepicker.selectMonth': 'Monat auswählen',
  'common.datepicker.selectYear': 'Jahr auswählen',
  'common.datepicker.enterManually': 'Datum manuell eingeben',
  'common.datepicker.typeDate': 'Datum eingeben',
  'common.datepicker.dialog': 'Datumsauswahl',
  'common.datepicker.clearDate': 'Datum löschen',
  'common.success': 'Erfolg',
};
export default common;
