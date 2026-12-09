import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Beoordeling van uitgavenvoorstel',
  'family.recovery.domain.fx': 'Uitgave in een andere valuta',
  'family.recovery.domain.fxReview': 'Beoordeling van uitgave in een andere valuta',
  'family.recovery.domain.receiptReview': 'Beoordeling van bonvoorstel',
  'family.recovery.domain.bundle': 'Uitgave met bonnetjes',
  'family.recovery.domain.bundleReview': 'Beoordeling van uitgave met bonnetjes',
  'family.recovery.domain.nameSubject': 'Oorspronkelijke aanvraag · {subject}',
  'family.recovery.domain.checkSubject': 'Oorspronkelijk resultaat controleren: {subject}',
  'family.recovery.domain.retrySubject': 'Oorspronkelijke aanvraag opnieuw proberen: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Oorspronkelijke annulering opnieuw proberen: {subject}',
  'family.recovery.domain.cancelSubject': 'Oorspronkelijke aanvraag annuleren: {subject}…',
  'family.recovery.domain.decisionSubject': 'Beslissing over oorspronkelijke aanvraag: {subject}',
  'family.recovery.domain.confirmedSubject': 'Resultaat bevestigd: {subject}. De huidige reis wordt geladen…',
  'family.recovery.domain.cancelledSubject':
    'Oorspronkelijke aanvraag geannuleerd: {subject}. De huidige reis wordt geladen…',
  'family.recovery.domain.reviewCancelled':
    'Je beoordelingspoging is geannuleerd. Het voorstel blijft beschikbaar. De huidige reis wordt geladen…',
  'family.recovery.domain.reviewApproved':
    'Voorstelbeoordeling bevestigd (goedgekeurd): {subject}. De huidige reis wordt geladen…',
  'family.recovery.domain.reviewRejected':
    'Voorstelbeoordeling bevestigd (afgewezen): {subject}. De huidige reis wordt geladen…',
  'family.recovery.domain.oldSession':
    'Deze aanmelding kan de oorspronkelijke aanvraag controleren of annuleren. Opnieuw versturen vereist de oorspronkelijke aanmelding en toegestane schrijfacties.',
  'family.recovery.domain.expenseReviewHelp':
    'Als deze beoordeling al klaar is, blijft de beslissing staan. Anders wordt alleen je beoordelingspoging geannuleerd; het voorstel blijft beschikbaar.',
  'family.recovery.domain.expenseChangeHelp':
    'Deze uitgavenwijziging annuleren of het openstaande voorstel intrekken? Een voltooide uitgave blijft opgeslagen. Het origineel blijft bewaard voor export.',
  'family.recovery.domain.reviewHelp':
    'Je beoordelingspoging annuleren? Een voltooide beslissing blijft staan en het voorstel van de auteur blijft onafhankelijk.',
  'family.recovery.domain.fxChangeHelp':
    'Deze wijziging van een uitgave in vreemde valuta annuleren of het openstaande voorstel intrekken? Een voltooide uitgave en de bonnetjes blijven opgeslagen.',
  'family.recovery.domain.bundleChangeHelp':
    'Deze wijziging van uitgave en bonnetjes annuleren of het openstaande voorstel intrekken? Een voltooide uitgave en de bonnetjes blijven opgeslagen.',
  'family.recovery.domain.receiptChangeHelp':
    'Deze bonwijziging annuleren of het openstaande voorstel intrekken? Een voltooide bijlage blijft opgeslagen.',
  'family.recovery.domain.paymentCancelHelp':
    'Deze aanvraag annuleren? Een voltooide betaling, voorstel of beslissing blijft opgeslagen. Een opgeslagen voorstel intrekken is een aparte actie.',
  'family.recovery.domain.paymentProposed':
    'Voorstel ter beoordeling opgeslagen: {subject}. De huidige saldi zijn vernieuwd.',
  'family.recovery.domain.paymentSuperseded':
    'Deze aanvraag heeft niet over het voorstel beslist. De huidige saldi zijn vernieuwd.',
  'family.recovery.domain.paymentApproved': 'Voorstel goedgekeurd: {subject}. De huidige saldi zijn vernieuwd.',
  'family.recovery.domain.paymentRejected': 'Voorstel afgewezen: {subject}. De huidige saldi zijn vernieuwd.',
  'family.recovery.domain.paymentWithdrawn': 'Voorstel ingetrokken: {subject}. De huidige saldi zijn vernieuwd.',
  'family.recovery.domain.paymentCancelled':
    'Oorspronkelijke aanvraag geannuleerd: {subject}. De huidige saldi zijn vernieuwd.',
  'family.recovery.domain.paymentConfirmed': 'Resultaat bevestigd: {subject}. De huidige saldi zijn vernieuwd.',
  'family.recovery.domain.packingTitle': 'Beslissingen over paklijstherstel',
  'family.recovery.domain.cancelBagQuestion': 'Deze opgeslagen taswijziging annuleren?',
  'family.recovery.domain.cancelRestoreQuestion': 'Deze opgeslagen herstelpoging annuleren?',
  'family.recovery.domain.bagCancelled':
    'De opgeslagen taswijziging is geannuleerd. Het origineel blijft bewaard voor export.',
  'family.recovery.domain.restoreCancelled':
    'Dit opgeslagen herstel is geannuleerd. Het origineel blijft bewaard voor export.',
  'family.recovery.domain.bagCommitted':
    'De eerdere taswijziging is al uitgevoerd. Vernieuw de reis om de huidige status te zien.',
  'family.recovery.domain.restoreCommitted':
    'Het eerdere herstel is al uitgevoerd. Vernieuw de reis om de huidige status te zien.',
  'family.recovery.domain.findParent': 'Bovenliggende tas zoeken',
  'family.recovery.domain.noParent':
    'Er hoeft geen verwijderde bovenliggende tas te worden hersteld. De opgeslagen poging blijft ongewijzigd.',
  'family.recovery.domain.parentQuestion': 'Bovenliggende tas {name} herstellen?',
  'family.recovery.domain.parentRestore': 'Bovenliggende tas herstellen',
  'family.recovery.domain.childCommitted': 'Het opgeslagen herstel is al uitgevoerd.',
  'family.recovery.domain.parentRestored':
    'Bovenliggende tas hersteld. Het resterende opgeslagen herstel blijft ongewijzigd.',
  'family.recovery.domain.parentUnknown':
    'Het herstel van de bovenliggende tas is onbeslist; behoud de oorspronkelijke poging.',
  'family.recovery.domain.cancelBagRestore': 'Opgeslagen tasherstel annuleren',
  'family.recovery.domain.cancelListRestore': 'Opgeslagen lijstherstel annuleren',
  'family.recovery.domain.cancelBagChange': 'Opgeslagen taswijziging annuleren',
  'family.recovery.domain.cancelItemRestore': 'Opgeslagen artikelherstel annuleren',
  'family.recovery.domain.newQuestion': 'Nieuw herstel met de huidige reis proberen?',
  'family.recovery.domain.prepareNew': 'Nieuw herstel voorbereiden',
  'family.recovery.domain.prepareNewList': 'Nieuw herstel voorbereiden · lijst',
  'family.recovery.domain.prepareNewBag': 'Nieuw herstel voorbereiden · tas',
  'family.recovery.domain.prepareNewItem': 'Nieuw herstel voorbereiden · artikel',
  'family.recovery.domain.more': 'Meer opgeslagen herstelpogingen',
  'family.recovery.domain.exportHelp': 'De oorspronkelijke opgeslagen poging blijft beschikbaar voor export.',
  'family.recovery.domain.keep': 'Huidige poging behouden',
  'family.recovery.domain.refresh': 'Reis vernieuwen',

  'family.recovery.title': 'Opgeslagen werk herstellen',
  'family.recovery.original': 'Oorspronkelijk opgeslagen werk',
  'family.recovery.check': 'Oorspronkelijke opslag controleren',
  'family.recovery.retry': 'Oorspronkelijke opslag opnieuw proberen',
  'family.recovery.retryCancel': 'Oorspronkelijke annulering opnieuw proberen',
  'family.recovery.inspect': 'Bewaard werk inspecteren',
  'family.recovery.notRetryable':
    'Dit werk kan hier niet opnieuw worden geprobeerd. Exporteer het of open de Offline-instellingen; er is niets verwijderd.',
  'family.recovery.unknownSave':
    'De oorspronkelijke opslag is nog onbeslist en ongewijzigd bewaard. Opnieuw proberen verstuurt dezelfde oorspronkelijke opdracht.',
  'family.recovery.unknownCancel':
    'De annulering is nog onbeslist. Het origineel blijft bewaard; opnieuw proberen herhaalt dezelfde annulering.',
  'family.recovery.actionFailed':
    'Deze herstelactie kon niet worden bevestigd. Inspecteer of exporteer het opgeslagen origineel voordat je het opnieuw probeert.',
  'family.recovery.proposed': 'Het voorstel is ter beoordeling opgeslagen. De huidige reis wordt geladen…',
  'family.recovery.rejected': 'Het voorstel is afgewezen. De huidige reis wordt geladen…',
  'family.recovery.superseded':
    'Deze beoordelingspoging heeft niet over het voorstel beslist. De huidige status wordt geladen…',
  'family.recovery.committed': 'De oorspronkelijke opslag is bevestigd. De huidige reis wordt geladen…',
  'family.recovery.cancelBooking':
    'De oorspronkelijke opslag van de boeking is geannuleerd en gearchiveerd. De huidige reis wordt geladen…',
  'family.recovery.cancelPlanner':
    'De oorspronkelijke opslag van de plek of het bezoek is geannuleerd en gearchiveerd. De huidige reis wordt geladen…',
  'family.recovery.cancelRestore':
    'Het oorspronkelijke herstel is geannuleerd en gearchiveerd. De huidige reis wordt geladen…',
  'family.recovery.cancelStay': 'De oorspronkelijke verblijfswijziging is geannuleerd. De huidige reis wordt geladen…',
  'family.recovery.cancelPacking':
    'De opgeslagen taswijziging is geannuleerd en gearchiveerd. De huidige reis wordt geladen…',
  'family.recovery.draftCancelled': 'Het concept is lokaal geannuleerd. De oorspronkelijke bonnetjes blijven bewaard.',
  'family.recovery.bookingDecision': 'Beslissing over de oorspronkelijke boekingsopslag',
  'family.recovery.plannerDecision': 'Beslissing over de oorspronkelijke plekopslag',
  'family.recovery.cancelBookingSave': 'Oorspronkelijke boekingsopslag annuleren…',
  'family.recovery.cancelPlannerSave': 'Oorspronkelijke planneropslag annuleren…',
  'family.recovery.bookingCancelHelp':
    'Deze oorspronkelijke boekingsopslag annuleren? Als deze al is opgeslagen, blijft die opgeslagen. Het origineel blijft beschikbaar voor export. Na het vernieuwen van de reis moet een gecorrigeerde opslag apart worden gestart.',
  'family.recovery.plannerCancelHelp':
    'Deze oorspronkelijke opslag van een plek of bezoek annuleren? Als deze al is opgeslagen, blijft die opgeslagen. Het origineel blijft beschikbaar voor export. Na het vernieuwen van de reis moet een gecorrigeerde opslag apart worden gestart.',
  'family.recovery.confirmTitle': 'Annulering van oorspronkelijke opslag bevestigen',
  'family.recovery.keep': 'Oorspronkelijke opslag behouden',
  'family.recovery.confirm': 'Annulering bevestigen',

  'common.save': 'Opslaan',
  'common.showMore': 'Meer tonen',
  'common.showLess': 'Minder tonen',
  'common.cancel': 'Annuleren',
  'common.clear': 'Wissen',
  'common.delete': 'Verwijderen',
  'common.preview': 'Voorbeeld',
  'common.edit': 'Bewerken',
  'common.add': 'Toevoegen',
  'common.loading': 'Laden...',
  'common.import': 'Importeren',
  'common.select': 'Selecteren',
  'common.selectAll': 'Alles selecteren',
  'common.deselectAll': 'Alles deselecteren',
  'common.error': 'Fout',
  'common.unknownError': 'Onbekende fout',
  'common.tooManyAttempts': 'Te veel pogingen. Probeer het later opnieuw.',
  'common.back': 'Terug',
  'common.all': 'Alles',
  'common.close': 'Sluiten',
  'common.open': 'Openen',
  'common.upload': 'Uploaden',
  'common.search': 'Zoeken',
  'common.confirm': 'Bevestigen',
  'common.ok': 'OK',
  'common.yes': 'Ja',
  'common.no': 'Nee',
  'common.or': 'of',
  'common.none': 'Geen',
  'common.date': 'Datum',
  'common.rename': 'Hernoemen',
  'common.discardChanges': 'Wijzigingen verwerpen',
  'common.discard': 'Verwerpen',
  'common.name': 'Naam',
  'common.email': 'E-mail',
  'common.password': 'Wachtwoord',
  'common.saving': 'Opslaan...',
  'common.saved': 'Opgeslagen',
  'common.expand': 'Uitvouwen',
  'common.collapse': 'Inklappen',
  'common.update': 'Bijwerken',
  'common.change': 'Wijzigen',
  'common.uploading': 'Uploaden…',
  'common.backToPlanning': 'Terug naar planning',
  'common.reset': 'Resetten',
  'common.copy': 'Kopiëren',
  'common.copied': 'Gekopieerd',
  'common.justNow': 'zojuist',
  'common.hoursAgo': '{count}u geleden',
  'common.daysAgo': '{count}d geleden',
  'common.datepicker.prevMonth': 'Previous month', // en-fallback
  'common.datepicker.nextMonth': 'Next month', // en-fallback
  'common.datepicker.prevYear': 'Previous year', // en-fallback
  'common.datepicker.nextYear': 'Next year', // en-fallback
  'common.datepicker.prevYears': 'Previous years', // en-fallback
  'common.datepicker.nextYears': 'Next years', // en-fallback
  'common.datepicker.selectMonth': 'Select month', // en-fallback
  'common.datepicker.selectYear': 'Select year', // en-fallback
  'common.datepicker.enterManually': 'Enter date manually', // en-fallback
  'common.datepicker.typeDate': 'Type a date', // en-fallback
  'common.datepicker.dialog': 'Date picker', // en-fallback
  'common.datepicker.clearDate': 'Clear date', // en-fallback
  'common.success': 'Gelukt',
};
export default common;
