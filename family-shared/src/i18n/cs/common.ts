import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Kontrola návrhu výdaje',
  'family.recovery.domain.fx': 'Výdaj v jiné měně',
  'family.recovery.domain.fxReview': 'Kontrola výdaje v jiné měně',
  'family.recovery.domain.receiptReview': 'Kontrola návrhu účtenky',
  'family.recovery.domain.bundle': 'Výdaj s účtenkami',
  'family.recovery.domain.bundleReview': 'Kontrola výdaje s účtenkami',
  'family.recovery.domain.nameSubject': 'Původní požadavek · {subject}',
  'family.recovery.domain.checkSubject': 'Zkontrolovat původní výsledek: {subject}',
  'family.recovery.domain.retrySubject': 'Zopakovat původní požadavek: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Zopakovat původní zrušení: {subject}',
  'family.recovery.domain.cancelSubject': 'Zrušit původní požadavek: {subject}…',
  'family.recovery.domain.decisionSubject': 'Rozhodnutí o původním požadavku: {subject}',
  'family.recovery.domain.confirmedSubject': 'Výsledek potvrzen: {subject}. Načítání aktuální cesty…',
  'family.recovery.domain.cancelledSubject': 'Původní požadavek zrušen: {subject}. Načítání aktuální cesty…',
  'family.recovery.domain.reviewCancelled':
    'Váš pokus o kontrolu byl zrušen. Návrh zůstává dostupný. Načítání aktuální cesty…',
  'family.recovery.domain.reviewApproved': 'Kontrola návrhu potvrzena (schváleno): {subject}. Načítání aktuální cesty…',
  'family.recovery.domain.reviewRejected': 'Kontrola návrhu potvrzena (zamítnuto): {subject}. Načítání aktuální cesty…',
  'family.recovery.domain.oldSession':
    'Toto přihlášení může zkontrolovat nebo zrušit původní požadavek. Opětovné odeslání vyžaduje původní přihlášení a povolené zápisy.',
  'family.recovery.domain.expenseReviewHelp':
    'Pokud již byla kontrola dokončena, její rozhodnutí platí. Jinak se zruší pouze váš pokus o kontrolu; návrh zůstává dostupný.',
  'family.recovery.domain.expenseChangeHelp':
    'Zrušit tuto změnu výdaje nebo stáhnout čekající návrh? Dokončený výdaj zůstane uložen. Originál je zachován pro export.',
  'family.recovery.domain.reviewHelp':
    'Zrušit váš pokus o kontrolu? Dokončené rozhodnutí platí a návrh autora zůstává nezávislý.',
  'family.recovery.domain.fxChangeHelp':
    'Zrušit tuto změnu výdaje v cizí měně nebo stáhnout čekající návrh? Dokončený výdaj a jeho účtenky zůstanou uložené.',
  'family.recovery.domain.bundleChangeHelp':
    'Zrušit tuto změnu výdaje a účtenek nebo stáhnout čekající návrh? Dokončený výdaj a jeho účtenky zůstanou uložené.',
  'family.recovery.domain.receiptChangeHelp':
    'Zrušit tuto změnu účtenky nebo stáhnout čekající návrh? Dokončená příloha zůstane uložená.',
  'family.recovery.domain.paymentCancelHelp':
    'Zrušit tento požadavek? Dokončená platba, návrh nebo rozhodnutí zůstanou uložené. Stažení uloženého návrhu je samostatná akce.',
  'family.recovery.domain.paymentProposed': 'Návrh uložen ke kontrole: {subject}. Aktuální zůstatky byly obnoveny.',
  'family.recovery.domain.paymentSuperseded': 'Tento požadavek nerozhodl o návrhu. Aktuální zůstatky byly obnoveny.',
  'family.recovery.domain.paymentApproved': 'Návrh schválen: {subject}. Aktuální zůstatky byly obnoveny.',
  'family.recovery.domain.paymentRejected': 'Návrh zamítnut: {subject}. Aktuální zůstatky byly obnoveny.',
  'family.recovery.domain.paymentWithdrawn': 'Návrh stažen: {subject}. Aktuální zůstatky byly obnoveny.',
  'family.recovery.domain.paymentCancelled': 'Původní požadavek zrušen: {subject}. Aktuální zůstatky byly obnoveny.',
  'family.recovery.domain.paymentConfirmed': 'Výsledek potvrzen: {subject}. Aktuální zůstatky byly obnoveny.',
  'family.recovery.domain.packingTitle': 'Rozhodnutí o obnovení balení',
  'family.recovery.domain.cancelBagQuestion': 'Zrušit tuto uloženou změnu zavazadla?',
  'family.recovery.domain.cancelRestoreQuestion': 'Zrušit tento uložený pokus o obnovení?',
  'family.recovery.domain.bagCancelled': 'Uložená změna zavazadla byla zrušena. Originál je zachován pro export.',
  'family.recovery.domain.restoreCancelled': 'Toto uložené obnovení bylo zrušeno. Originál je zachován pro export.',
  'family.recovery.domain.bagCommitted':
    'Dřívější změna zavazadla již byla provedena. Obnovte cestu pro zobrazení aktuálního stavu.',
  'family.recovery.domain.restoreCommitted':
    'Dřívější obnovení již bylo provedeno. Obnovte cestu pro zobrazení aktuálního stavu.',
  'family.recovery.domain.findParent': 'Najít nadřazené zavazadlo',
  'family.recovery.domain.noParent':
    'Žádné smazané nadřazené zavazadlo nepotřebuje obnovit. Uložený pokus zůstává nezměněn.',
  'family.recovery.domain.parentQuestion': 'Obnovit nadřazené zavazadlo {name}?',
  'family.recovery.domain.parentRestore': 'Obnovit nadřazené zavazadlo',
  'family.recovery.domain.childCommitted': 'Uložené obnovení již bylo provedeno.',
  'family.recovery.domain.parentRestored':
    'Nadřazené zavazadlo obnoveno. Zbývající uložené obnovení zůstává nezměněno.',
  'family.recovery.domain.parentUnknown': 'Nadřazené obnovení je nevyřešené; zachovejte původní pokus.',
  'family.recovery.domain.cancelBagRestore': 'Zrušit uložené obnovení zavazadla',
  'family.recovery.domain.cancelListRestore': 'Zrušit uložené obnovení seznamu',
  'family.recovery.domain.cancelBagChange': 'Zrušit uloženou změnu zavazadla',
  'family.recovery.domain.cancelItemRestore': 'Zrušit uložené obnovení položky',
  'family.recovery.domain.newQuestion': 'Zkusit nové obnovení s aktuální cestou?',
  'family.recovery.domain.prepareNew': 'Připravit nové obnovení',
  'family.recovery.domain.prepareNewList': 'Připravit nové obnovení · seznam',
  'family.recovery.domain.prepareNewBag': 'Připravit nové obnovení · zavazadlo',
  'family.recovery.domain.prepareNewItem': 'Připravit nové obnovení · položka',
  'family.recovery.domain.more': 'Další uložená obnovení',
  'family.recovery.domain.exportHelp': 'Původní uložený pokus zůstává dostupný pro export.',
  'family.recovery.domain.keep': 'Zachovat aktuální pokus',
  'family.recovery.domain.refresh': 'Obnovit cestu',

  'family.recovery.title': 'Obnovení uložené práce',
  'family.recovery.original': 'Původní uložená práce',
  'family.recovery.check': 'Zkontrolovat původní uložení',
  'family.recovery.retry': 'Zopakovat původní uložení',
  'family.recovery.retryCancel': 'Zopakovat původní zrušení',
  'family.recovery.inspect': 'Prohlédnout zachovanou práci',
  'family.recovery.notRetryable':
    'Tuto práci zde nelze zopakovat. Exportujte ji nebo otevřete nastavení Offline; nic nebylo odstraněno.',
  'family.recovery.unknownSave':
    'Původní uložení je stále nevyřešené a zachované beze změn. Opakování odešle stejný původní příkaz.',
  'family.recovery.unknownCancel':
    'Zrušení je nevyřešené. Originál zůstává zachován; opakování zopakuje stejné zrušení.',
  'family.recovery.actionFailed':
    'Tuto akci obnovení se nepodařilo potvrdit. Před dalším pokusem zkontrolujte nebo exportujte uložený originál.',
  'family.recovery.proposed': 'Návrh byl uložen ke kontrole. Načítání aktuální cesty…',
  'family.recovery.rejected': 'Návrh byl zamítnut. Načítání aktuální cesty…',
  'family.recovery.superseded': 'Tento pokus o kontrolu nerozhodl o návrhu. Načítání jeho aktuálního stavu…',
  'family.recovery.committed': 'Původní uložení je potvrzeno. Načítání aktuální cesty…',
  'family.recovery.cancelBooking': 'Původní uložení rezervace bylo zrušeno a archivováno. Načítání aktuální cesty…',
  'family.recovery.cancelPlanner':
    'Původní uložení místa nebo návštěvy bylo zrušeno a archivováno. Načítání aktuální cesty…',
  'family.recovery.cancelRestore': 'Původní obnovení bylo zrušeno a archivováno. Načítání aktuální cesty…',
  'family.recovery.cancelStay': 'Původní změna ubytování byla zrušena. Načítání aktuální cesty…',
  'family.recovery.cancelPacking': 'Uložená změna zavazadla byla zrušena a archivována. Načítání aktuální cesty…',
  'family.recovery.draftCancelled': 'Koncept byl zrušen místně. Jeho původní účtenky zůstávají zachovány.',
  'family.recovery.bookingDecision': 'Rozhodnutí o původním uložení rezervace',
  'family.recovery.plannerDecision': 'Rozhodnutí o původním uložení místa',
  'family.recovery.cancelBookingSave': 'Zrušit původní uložení rezervace…',
  'family.recovery.cancelPlannerSave': 'Zrušit původní uložení plánovače…',
  'family.recovery.bookingCancelHelp':
    'Zrušit toto původní uložení rezervace? Pokud již bylo uloženo, zůstane uložené. Originál zůstane zachován pro export. Opravené uložení je nutné zahájit samostatně po obnovení cesty.',
  'family.recovery.plannerCancelHelp':
    'Zrušit toto původní uložení místa nebo návštěvy? Pokud již bylo uloženo, zůstane uložené. Originál zůstane zachován pro export. Opravené uložení je nutné zahájit samostatně po obnovení cesty.',
  'family.recovery.confirmTitle': 'Potvrdit zrušení původního uložení',
  'family.recovery.keep': 'Zachovat původní uložení',
  'family.recovery.confirm': 'Potvrdit zrušení',

  'common.save': 'Uložit',
  'common.showMore': 'Zobrazit více',
  'common.showLess': 'Zobrazit méně',
  'common.cancel': 'Zrušit',
  'common.clear': 'Vymazat',
  'common.delete': 'Smazat',
  'common.preview': 'Náhled',
  'common.edit': 'Upravit',
  'common.add': 'Přidat',
  'common.loading': 'Načítání...',
  'common.import': 'Importovat',
  'common.select': 'Vybrat',
  'common.selectAll': 'Vybrat vše',
  'common.deselectAll': 'Zrušit výběr všeho',
  'common.error': 'Chyba',
  'common.unknownError': 'Neznámá chyba',
  'common.tooManyAttempts': 'Příliš mnoho pokusů. Zkuste to prosím znovu.',
  'common.back': 'Zpět',
  'common.all': 'Vše',
  'common.close': 'Zavřít',
  'common.open': 'Otevřít',
  'common.upload': 'Nahrát',
  'common.search': 'Hledat',
  'common.confirm': 'Potvrdit',
  'common.ok': 'OK',
  'common.yes': 'Ano',
  'common.no': 'Ne',
  'common.or': 'nebo',
  'common.none': 'Žádné',
  'common.date': 'Datum',
  'common.rename': 'Přejmenovat',
  'common.discardChanges': 'Zahodit změny',
  'common.discard': 'Zahodit',
  'common.name': 'Jméno',
  'common.email': 'E-mail',
  'common.password': 'Heslo',
  'common.saving': 'Ukládání...',
  'common.expand': 'Rozbalit',
  'common.collapse': 'Sbalit',
  'common.saved': 'Uloženo',
  'common.update': 'Aktualizovat',
  'common.change': 'Změnit',
  'common.uploading': 'Nahrávání…',
  'common.backToPlanning': 'Zpět k plánování',
  'common.reset': 'Resetovat',
  'common.copy': 'Kopírovat',
  'common.copied': 'Zkopírováno',
  'common.justNow': 'právě teď',
  'common.hoursAgo': 'před {count} h',
  'common.daysAgo': 'před {count} d',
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
  'common.success': 'Úspěch',
};
export default common;
