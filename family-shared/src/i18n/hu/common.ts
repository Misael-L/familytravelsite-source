import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Kiadási javaslat felülvizsgálata',
  'family.recovery.domain.fx': 'Kiadás más pénznemben',
  'family.recovery.domain.fxReview': 'Más pénznemű kiadás felülvizsgálata',
  'family.recovery.domain.receiptReview': 'Bizonylatjavaslat felülvizsgálata',
  'family.recovery.domain.bundle': 'Kiadás bizonylatokkal',
  'family.recovery.domain.bundleReview': 'Bizonylatos kiadás felülvizsgálata',
  'family.recovery.domain.nameSubject': 'Eredeti kérés · {subject}',
  'family.recovery.domain.checkSubject': 'Eredeti eredmény ellenőrzése: {subject}',
  'family.recovery.domain.retrySubject': 'Eredeti kérés újrapróbálása: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Eredeti megszakítás újrapróbálása: {subject}',
  'family.recovery.domain.cancelSubject': 'Eredeti kérés megszakítása: {subject}…',
  'family.recovery.domain.decisionSubject': 'Döntés az eredeti kérésről: {subject}',
  'family.recovery.domain.confirmedSubject': 'Eredmény megerősítve: {subject}. Az aktuális utazás betöltése…',
  'family.recovery.domain.cancelledSubject': 'Eredeti kérés megszakítva: {subject}. Az aktuális utazás betöltése…',
  'family.recovery.domain.reviewCancelled':
    'A felülvizsgálati kísérleted megszakítva. A javaslat továbbra is elérhető. Az aktuális utazás betöltése…',
  'family.recovery.domain.reviewApproved':
    'Javaslat felülvizsgálata megerősítve (jóváhagyva): {subject}. Az aktuális utazás betöltése…',
  'family.recovery.domain.reviewRejected':
    'Javaslat felülvizsgálata megerősítve (elutasítva): {subject}. Az aktuális utazás betöltése…',
  'family.recovery.domain.oldSession':
    'Ezzel a bejelentkezéssel ellenőrizheted vagy megszakíthatod az eredeti kérést. Az újraküldéshez az eredeti bejelentkezés és engedélyezett írás szükséges.',
  'family.recovery.domain.expenseReviewHelp':
    'Ha a felülvizsgálat már befejeződött, a döntése megmarad. Ellenkező esetben csak a felülvizsgálati kísérleted szakad meg; a javaslat továbbra is elérhető.',
  'family.recovery.domain.expenseChangeHelp':
    'Megszakítod ezt a kiadásmódosítást vagy visszavonod a függő javaslatot? A befejezett kiadás mentve marad. Az eredeti megmarad exportáláshoz.',
  'family.recovery.domain.reviewHelp':
    'Megszakítod a felülvizsgálati kísérletedet? A befejezett döntés megmarad és a szerző javaslata független marad.',
  'family.recovery.domain.fxChangeHelp':
    'Megszakítod ezt a devizás kiadásmódosítást vagy visszavonod a függő javaslatot? A befejezett kiadás és bizonylatai mentve maradnak.',
  'family.recovery.domain.bundleChangeHelp':
    'Megszakítod ezt a kiadás- és bizonylatmódosítást vagy visszavonod a függő javaslatot? A befejezett kiadás és bizonylatai mentve maradnak.',
  'family.recovery.domain.receiptChangeHelp':
    'Megszakítod ezt a bizonylatmódosítást vagy visszavonod a függő javaslatot? A befejezett melléklet mentve marad.',
  'family.recovery.domain.paymentCancelHelp':
    'Megszakítod ezt a kérést? A befejezett fizetés, javaslat vagy döntés mentve marad. A mentett javaslat visszavonása külön művelet.',
  'family.recovery.domain.paymentProposed':
    'Javaslat mentve felülvizsgálatra: {subject}. Az aktuális egyenlegek frissültek.',
  'family.recovery.domain.paymentSuperseded':
    'Ez a kérés nem döntötte el a javaslatot. Az aktuális egyenlegek frissültek.',
  'family.recovery.domain.paymentApproved': 'Javaslat jóváhagyva: {subject}. Az aktuális egyenlegek frissültek.',
  'family.recovery.domain.paymentRejected': 'Javaslat elutasítva: {subject}. Az aktuális egyenlegek frissültek.',
  'family.recovery.domain.paymentWithdrawn': 'Javaslat visszavonva: {subject}. Az aktuális egyenlegek frissültek.',
  'family.recovery.domain.paymentCancelled': 'Eredeti kérés megszakítva: {subject}. Az aktuális egyenlegek frissültek.',
  'family.recovery.domain.paymentConfirmed': 'Eredmény megerősítve: {subject}. Az aktuális egyenlegek frissültek.',
  'family.recovery.domain.packingTitle': 'Csomagolási visszaállítási döntések',
  'family.recovery.domain.cancelBagQuestion': 'Megszakítod ezt a mentett táskamódosítást?',
  'family.recovery.domain.cancelRestoreQuestion': 'Megszakítod ezt a mentett visszaállítási kísérletet?',
  'family.recovery.domain.bagCancelled': 'A mentett táskamódosítás megszakítva. Az eredeti megmarad exportáláshoz.',
  'family.recovery.domain.restoreCancelled':
    'Ez a mentett visszaállítás megszakítva. Az eredeti megmarad exportáláshoz.',
  'family.recovery.domain.bagCommitted':
    'A korábbi táskamódosítás már végrehajtódott. Frissítsd az utazást az aktuális állapothoz.',
  'family.recovery.domain.restoreCommitted':
    'A korábbi visszaállítás már végrehajtódott. Frissítsd az utazást az aktuális állapothoz.',
  'family.recovery.domain.findParent': 'Szülőtáska keresése',
  'family.recovery.domain.noParent': 'Nincs visszaállítandó törölt szülőtáska. A mentett kísérlet változatlan.',
  'family.recovery.domain.parentQuestion': 'Visszaállítod a(z) {name} szülőtáskát?',
  'family.recovery.domain.parentRestore': 'Szülőtáska visszaállítása',
  'family.recovery.domain.childCommitted': 'A mentett visszaállítás már végrehajtódott.',
  'family.recovery.domain.parentRestored': 'Szülőtáska visszaállítva. A hátralévő mentett visszaállítás változatlan.',
  'family.recovery.domain.parentUnknown': 'A szülő visszaállítása eldöntetlen; tartsd meg az eredeti kísérletet.',
  'family.recovery.domain.cancelBagRestore': 'Mentett táskavisszaállítás megszakítása',
  'family.recovery.domain.cancelListRestore': 'Mentett listavisszaállítás megszakítása',
  'family.recovery.domain.cancelBagChange': 'Mentett táskamódosítás megszakítása',
  'family.recovery.domain.cancelItemRestore': 'Mentett elemvisszaállítás megszakítása',
  'family.recovery.domain.newQuestion': 'Megpróbálsz új visszaállítást az aktuális utazással?',
  'family.recovery.domain.prepareNew': 'Új visszaállítás előkészítése',
  'family.recovery.domain.prepareNewList': 'Új visszaállítás előkészítése · lista',
  'family.recovery.domain.prepareNewBag': 'Új visszaállítás előkészítése · táska',
  'family.recovery.domain.prepareNewItem': 'Új visszaállítás előkészítése · elem',
  'family.recovery.domain.more': 'További mentett visszaállítások',
  'family.recovery.domain.exportHelp': 'Az eredeti mentett kísérlet továbbra is exportálható.',
  'family.recovery.domain.keep': 'Aktuális kísérlet megtartása',
  'family.recovery.domain.refresh': 'Utazás frissítése',

  'family.recovery.title': 'Mentett munka helyreállítása',
  'family.recovery.original': 'Eredeti mentett munka',
  'family.recovery.check': 'Eredeti mentés ellenőrzése',
  'family.recovery.retry': 'Eredeti mentés újrapróbálása',
  'family.recovery.retryCancel': 'Eredeti megszakítás újrapróbálása',
  'family.recovery.inspect': 'Megőrzött munka vizsgálata',
  'family.recovery.notRetryable':
    'Ez a munka itt nem próbálható újra. Exportáld vagy nyisd meg az Offline beállításokat; semmi nem lett eltávolítva.',
  'family.recovery.unknownSave':
    'Az eredeti mentés továbbra is eldöntetlen, és változatlanul megmaradt. Az újrapróbálás ugyanazt az eredeti parancsot küldi el.',
  'family.recovery.unknownCancel':
    'A megszakítás eldöntetlen. Az eredeti megmarad; az újrapróbálás ugyanazt a megszakítást ismétli meg.',
  'family.recovery.actionFailed':
    'Ez a helyreállítási művelet nem volt megerősíthető. Újabb próbálkozás előtt vizsgáld meg vagy exportáld a mentett eredetit.',
  'family.recovery.proposed': 'A javaslat mentve lett felülvizsgálatra. Az aktuális utazás betöltése…',
  'family.recovery.rejected': 'A javaslat el lett utasítva. Az aktuális utazás betöltése…',
  'family.recovery.superseded':
    'Ez a felülvizsgálati kísérlet nem döntötte el a javaslatot. Aktuális állapotának betöltése…',
  'family.recovery.committed': 'Az eredeti mentés megerősítve. Az aktuális utazás betöltése…',
  'family.recovery.cancelBooking': 'Az eredeti foglalásmentés megszakítva és archiválva. Az aktuális utazás betöltése…',
  'family.recovery.cancelPlanner':
    'Az eredeti hely- vagy látogatásmentés megszakítva és archiválva. Az aktuális utazás betöltése…',
  'family.recovery.cancelRestore': 'Az eredeti visszaállítás megszakítva és archiválva. Az aktuális utazás betöltése…',
  'family.recovery.cancelStay': 'Az eredeti szállásmódosítás megszakítva. Az aktuális utazás betöltése…',
  'family.recovery.cancelPacking': 'A mentett táskamódosítás megszakítva és archiválva. Az aktuális utazás betöltése…',
  'family.recovery.draftCancelled': 'A piszkozat helyileg törölve lett. Eredeti bizonylatai megmaradtak.',
  'family.recovery.bookingDecision': 'Döntés az eredeti foglalásmentésről',
  'family.recovery.plannerDecision': 'Döntés az eredeti helymentésről',
  'family.recovery.cancelBookingSave': 'Eredeti foglalásmentés megszakítása…',
  'family.recovery.cancelPlannerSave': 'Eredeti tervezőmentés megszakítása…',
  'family.recovery.bookingCancelHelp':
    'Megszakítod ezt az eredeti foglalásmentést? Ha már mentve lett, mentve marad. Az eredeti megmarad exportáláshoz. A javított mentést külön kell elindítani az utazás frissítése után.',
  'family.recovery.plannerCancelHelp':
    'Megszakítod ezt az eredeti hely- vagy látogatásmentést? Ha már mentve lett, mentve marad. Az eredeti megmarad exportáláshoz. A javított mentést külön kell elindítani az utazás frissítése után.',
  'family.recovery.confirmTitle': 'Eredeti mentés megszakításának megerősítése',
  'family.recovery.keep': 'Eredeti mentés megtartása',
  'family.recovery.confirm': 'Megszakítás megerősítése',

  'common.save': 'Mentés',
  'common.showMore': 'Továbbiak',
  'common.showLess': 'Kevesebb',
  'common.cancel': 'Mégse',
  'common.clear': 'Törlés',
  'common.delete': 'Törlés',
  'common.preview': 'Előnézet',
  'common.edit': 'Szerkesztés',
  'common.add': 'Hozzáadás',
  'common.loading': 'Betöltés...',
  'common.import': 'Importálás',
  'common.select': 'Kiválaszt',
  'common.selectAll': 'Mindet kiválaszt',
  'common.deselectAll': 'Összes kijelölés megszüntetése',
  'common.error': 'Hiba',
  'common.unknownError': 'Ismeretlen hiba',
  'common.tooManyAttempts': 'Túl sok próbálkozás. Kérjük, próbálja újra később.',
  'common.back': 'Vissza',
  'common.all': 'Összes',
  'common.close': 'Bezárás',
  'common.open': 'Megnyitás',
  'common.upload': 'Feltöltés',
  'common.search': 'Keresés',
  'common.confirm': 'Megerősítés',
  'common.ok': 'OK',
  'common.yes': 'Igen',
  'common.no': 'Nem',
  'common.or': 'vagy',
  'common.none': 'Nincs',
  'common.date': 'Dátum',
  'common.rename': 'Átnevezés',
  'common.discardChanges': 'Változtatások elvetése',
  'common.discard': 'Elveti',
  'common.name': 'Név',
  'common.email': 'E-mail',
  'common.password': 'Jelszó',
  'common.saving': 'Mentés...',
  'common.expand': 'Kibontás',
  'common.collapse': 'Összecsukás',
  'common.saved': 'Mentve',
  'common.update': 'Frissítés',
  'common.change': 'Módosítás',
  'common.uploading': 'Feltöltés…',
  'common.backToPlanning': 'Vissza a tervezéshez',
  'common.reset': 'Visszaállítás',
  'common.copy': 'Másolás',
  'common.copied': 'Másolva',
  'common.justNow': 'az imént',
  'common.hoursAgo': '{count} órája',
  'common.daysAgo': '{count} napja',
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
  'common.success': 'Sikeres',
};
export default common;
