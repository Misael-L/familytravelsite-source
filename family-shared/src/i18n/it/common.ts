import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Revisione della proposta di spesa',
  'family.recovery.domain.fx': 'Spesa in un’altra valuta',
  'family.recovery.domain.fxReview': 'Revisione di una spesa in un’altra valuta',
  'family.recovery.domain.receiptReview': 'Revisione della proposta di ricevuta',
  'family.recovery.domain.bundle': 'Spesa con ricevute',
  'family.recovery.domain.bundleReview': 'Revisione di una spesa con ricevute',
  'family.recovery.domain.nameSubject': 'Richiesta originale · {subject}',
  'family.recovery.domain.checkSubject': 'Controlla risultato originale: {subject}',
  'family.recovery.domain.retrySubject': 'Riprova richiesta originale: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Riprova annullamento originale: {subject}',
  'family.recovery.domain.cancelSubject': 'Annulla richiesta originale: {subject}…',
  'family.recovery.domain.decisionSubject': 'Decisione sulla richiesta originale: {subject}',
  'family.recovery.domain.confirmedSubject': 'Risultato confermato: {subject}. Caricamento del viaggio attuale…',
  'family.recovery.domain.cancelledSubject':
    'Richiesta originale annullata: {subject}. Caricamento del viaggio attuale…',
  'family.recovery.domain.reviewCancelled':
    'Il tuo tentativo di revisione è stato annullato. La proposta resta disponibile. Caricamento del viaggio attuale…',
  'family.recovery.domain.reviewApproved':
    'Revisione della proposta confermata (approvata): {subject}. Caricamento del viaggio attuale…',
  'family.recovery.domain.reviewRejected':
    'Revisione della proposta confermata (rifiutata): {subject}. Caricamento del viaggio attuale…',
  'family.recovery.domain.oldSession':
    'Questa sessione può controllare o annullare la richiesta originale. Per reinviarla servono la sessione originale e scritture abilitate.',
  'family.recovery.domain.expenseReviewHelp':
    'Se questa revisione è già terminata, la decisione resta valida. Altrimenti si annulla solo il tuo tentativo di revisione; la proposta resta disponibile.',
  'family.recovery.domain.expenseChangeHelp':
    'Annullare questa modifica di spesa o ritirare la proposta in sospeso? Una spesa completata resta salvata. L’originale è conservato per l’esportazione.',
  'family.recovery.domain.reviewHelp':
    'Annullare il tuo tentativo di revisione? Una decisione completata resta valida e la proposta dell’autore resta indipendente.',
  'family.recovery.domain.fxChangeHelp':
    'Annullare questa modifica di spesa in valuta estera o ritirare la proposta in sospeso? Una spesa completata e le sue ricevute restano salvate.',
  'family.recovery.domain.bundleChangeHelp':
    'Annullare questa modifica di spesa e ricevute o ritirare la proposta in sospeso? Una spesa completata e le sue ricevute restano salvate.',
  'family.recovery.domain.receiptChangeHelp':
    'Annullare questa modifica di ricevuta o ritirare la proposta in sospeso? Un allegato completato resta salvato.',
  'family.recovery.domain.paymentCancelHelp':
    'Annullare questa richiesta? Un pagamento, una proposta o una decisione completati restano salvati. Ritirare una proposta salvata è un’azione separata.',
  'family.recovery.domain.paymentProposed':
    'Proposta salvata per la revisione: {subject}. I saldi attuali sono stati aggiornati.',
  'family.recovery.domain.paymentSuperseded':
    'Questa richiesta non ha deciso la proposta. I saldi attuali sono stati aggiornati.',
  'family.recovery.domain.paymentApproved': 'Proposta approvata: {subject}. I saldi attuali sono stati aggiornati.',
  'family.recovery.domain.paymentRejected': 'Proposta rifiutata: {subject}. I saldi attuali sono stati aggiornati.',
  'family.recovery.domain.paymentWithdrawn': 'Proposta ritirata: {subject}. I saldi attuali sono stati aggiornati.',
  'family.recovery.domain.paymentCancelled':
    'Richiesta originale annullata: {subject}. I saldi attuali sono stati aggiornati.',
  'family.recovery.domain.paymentConfirmed': 'Risultato confermato: {subject}. I saldi attuali sono stati aggiornati.',
  'family.recovery.domain.packingTitle': 'Decisioni di ripristino dei bagagli',
  'family.recovery.domain.cancelBagQuestion': 'Annullare questa modifica salvata del bagaglio?',
  'family.recovery.domain.cancelRestoreQuestion': 'Annullare questo tentativo di ripristino salvato?',
  'family.recovery.domain.bagCancelled':
    'La modifica salvata del bagaglio è stata annullata. L’originale è conservato per l’esportazione.',
  'family.recovery.domain.restoreCancelled':
    'Questo ripristino salvato è stato annullato. L’originale è conservato per l’esportazione.',
  'family.recovery.domain.bagCommitted':
    'La precedente modifica del bagaglio è già stata applicata. Aggiorna il viaggio per vedere lo stato attuale.',
  'family.recovery.domain.restoreCommitted':
    'Il ripristino precedente è già stato applicato. Aggiorna il viaggio per vedere lo stato attuale.',
  'family.recovery.domain.findParent': 'Trova bagaglio principale',
  'family.recovery.domain.noParent':
    'Nessun bagaglio principale eliminato deve essere ripristinato. Il tentativo salvato resta invariato.',
  'family.recovery.domain.parentQuestion': 'Ripristinare il bagaglio principale {name}?',
  'family.recovery.domain.parentRestore': 'Ripristina bagaglio principale',
  'family.recovery.domain.childCommitted': 'Il ripristino salvato è già stato applicato.',
  'family.recovery.domain.parentRestored':
    'Bagaglio principale ripristinato. Il ripristino salvato rimanente resta invariato.',
  'family.recovery.domain.parentUnknown':
    'Il ripristino del bagaglio principale è irrisolto; mantieni il tentativo originale.',
  'family.recovery.domain.cancelBagRestore': 'Annulla ripristino salvato del bagaglio',
  'family.recovery.domain.cancelListRestore': 'Annulla ripristino salvato della lista',
  'family.recovery.domain.cancelBagChange': 'Annulla modifica salvata del bagaglio',
  'family.recovery.domain.cancelItemRestore': 'Annulla ripristino salvato dell’articolo',
  'family.recovery.domain.newQuestion': 'Provare un nuovo ripristino usando il viaggio attuale?',
  'family.recovery.domain.prepareNew': 'Prepara nuovo ripristino',
  'family.recovery.domain.prepareNewList': 'Prepara nuovo ripristino · lista',
  'family.recovery.domain.prepareNewBag': 'Prepara nuovo ripristino · bagaglio',
  'family.recovery.domain.prepareNewItem': 'Prepara nuovo ripristino · articolo',
  'family.recovery.domain.more': 'Altri ripristini salvati',
  'family.recovery.domain.exportHelp': 'Il tentativo originale salvato resta disponibile per l’esportazione.',
  'family.recovery.domain.keep': 'Mantieni tentativo attuale',
  'family.recovery.domain.refresh': 'Aggiorna viaggio',

  'family.recovery.title': 'Recupero del lavoro salvato',
  'family.recovery.original': 'Lavoro originale salvato',
  'family.recovery.check': 'Controlla salvataggio originale',
  'family.recovery.retry': 'Riprova salvataggio originale',
  'family.recovery.retryCancel': 'Riprova annullamento originale',
  'family.recovery.inspect': 'Esamina lavoro conservato',
  'family.recovery.notRetryable':
    'Questo lavoro non può essere ritentato qui. Esportalo o apri le impostazioni Offline; non è stato rimosso nulla.',
  'family.recovery.unknownSave':
    'Il salvataggio originale è ancora irrisolto e conservato senza modifiche. Riprova invia lo stesso comando originale.',
  'family.recovery.unknownCancel':
    'L’annullamento è irrisolto. L’originale rimane conservato; Riprova ripete lo stesso annullamento.',
  'family.recovery.actionFailed':
    'Non è stato possibile confermare questa azione di recupero. Esamina o esporta l’originale salvato prima di riprovare.',
  'family.recovery.proposed': 'La proposta è salvata per la revisione. Caricamento del viaggio attuale…',
  'family.recovery.rejected': 'La proposta è stata rifiutata. Caricamento del viaggio attuale…',
  'family.recovery.superseded':
    'Questo tentativo di revisione non ha deciso la proposta. Caricamento del suo stato attuale…',
  'family.recovery.committed': 'Il salvataggio originale è confermato. Caricamento del viaggio attuale…',
  'family.recovery.cancelBooking':
    'Il salvataggio originale della prenotazione è stato annullato e archiviato. Caricamento del viaggio attuale…',
  'family.recovery.cancelPlanner':
    'Il salvataggio originale del luogo o della visita è stato annullato e archiviato. Caricamento del viaggio attuale…',
  'family.recovery.cancelRestore':
    'Il ripristino originale è stato annullato e archiviato. Caricamento del viaggio attuale…',
  'family.recovery.cancelStay':
    'La modifica originale del soggiorno è stata annullata. Caricamento del viaggio attuale…',
  'family.recovery.cancelPacking':
    'La modifica salvata del bagaglio è stata annullata e archiviata. Caricamento del viaggio attuale…',
  'family.recovery.draftCancelled': 'La bozza è stata annullata localmente. Le ricevute originali restano conservate.',
  'family.recovery.bookingDecision': 'Decisione sul salvataggio originale della prenotazione',
  'family.recovery.plannerDecision': 'Decisione sul salvataggio originale del luogo',
  'family.recovery.cancelBookingSave': 'Annulla salvataggio originale della prenotazione…',
  'family.recovery.cancelPlannerSave': 'Annulla salvataggio originale del pianificatore…',
  'family.recovery.bookingCancelHelp':
    'Annullare questo salvataggio originale della prenotazione? Se è già stato salvato, rimarrà salvato. L’originale sarà conservato per l’esportazione. Un salvataggio corretto deve essere avviato separatamente dopo l’aggiornamento del viaggio.',
  'family.recovery.plannerCancelHelp':
    'Annullare questo salvataggio originale del luogo o della visita? Se è già stato salvato, rimarrà salvato. L’originale sarà conservato per l’esportazione. Un salvataggio corretto deve essere avviato separatamente dopo l’aggiornamento del viaggio.',
  'family.recovery.confirmTitle': 'Conferma annullamento del salvataggio originale',
  'family.recovery.keep': 'Mantieni salvataggio originale',
  'family.recovery.confirm': 'Conferma annullamento',

  'common.save': 'Salva',
  'common.showMore': 'Mostra di più',
  'common.showLess': 'Mostra meno',
  'common.cancel': 'Annulla',
  'common.clear': 'Cancella',
  'common.delete': 'Elimina',
  'common.preview': 'Anteprima',
  'common.edit': 'Modifica',
  'common.add': 'Aggiungi',
  'common.loading': 'Caricamento...',
  'common.import': 'Importa',
  'common.select': 'Seleziona',
  'common.selectAll': 'Seleziona tutto',
  'common.deselectAll': 'Deseleziona tutto',
  'common.error': 'Errore',
  'common.unknownError': 'Errore sconosciuto',
  'common.tooManyAttempts': 'Troppi tentativi. Riprova più tardi.',
  'common.back': 'Indietro',
  'common.all': 'Tutti',
  'common.close': 'Chiudi',
  'common.open': 'Apri',
  'common.upload': 'Carica',
  'common.search': 'Cerca',
  'common.confirm': 'Conferma',
  'common.ok': 'OK',
  'common.yes': 'Sì',
  'common.no': 'No',
  'common.or': 'o',
  'common.none': 'Nessuno',
  'common.date': 'Data',
  'common.rename': 'Rinomina',
  'common.discardChanges': 'Scarta modifiche',
  'common.discard': 'Scarta',
  'common.name': 'Nome',
  'common.email': 'Email',
  'common.password': 'Password',
  'common.saving': 'Salvataggio...',
  'common.saved': 'Salvato',
  'common.expand': 'Espandi',
  'common.collapse': 'Comprimi',
  'common.update': 'Aggiorna',
  'common.change': 'Cambia',
  'common.uploading': 'Caricamento…',
  'common.backToPlanning': 'Torna al Programma',
  'common.reset': 'Reimposta',
  'common.copy': 'Copia',
  'common.copied': 'Copiato',
  'common.justNow': 'proprio ora',
  'common.hoursAgo': '{count}h fa',
  'common.daysAgo': '{count}g fa',
  'common.datepicker.prevMonth': 'Mese precedente',
  'common.datepicker.nextMonth': 'Mese prossimo',
  'common.datepicker.prevYear': 'Anno precedente',
  'common.datepicker.nextYear': 'Anno prossimo',
  'common.datepicker.prevYears': 'Anni precedenti',
  'common.datepicker.nextYears': 'Anni prossimi',
  'common.datepicker.selectMonth': 'Seleziona mese',
  'common.datepicker.selectYear': 'Seleziona anno',
  'common.datepicker.enterManually': 'Inserisci la data manualmente',
  'common.datepicker.typeDate': 'Inserisci una data',
  'common.datepicker.dialog': 'Selettore di date',
  'common.datepicker.clearDate': 'Cancella data',
  'common.success': 'Successo',
};
export default common;
