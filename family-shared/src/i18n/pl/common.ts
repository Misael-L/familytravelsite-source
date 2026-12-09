import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Przegląd propozycji wydatku',
  'family.recovery.domain.fx': 'Wydatek w innej walucie',
  'family.recovery.domain.fxReview': 'Przegląd wydatku w innej walucie',
  'family.recovery.domain.receiptReview': 'Przegląd propozycji rachunku',
  'family.recovery.domain.bundle': 'Wydatek z rachunkami',
  'family.recovery.domain.bundleReview': 'Przegląd wydatku z rachunkami',
  'family.recovery.domain.nameSubject': 'Pierwotne żądanie · {subject}',
  'family.recovery.domain.checkSubject': 'Sprawdź pierwotny wynik: {subject}',
  'family.recovery.domain.retrySubject': 'Ponów pierwotne żądanie: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Ponów pierwotne anulowanie: {subject}',
  'family.recovery.domain.cancelSubject': 'Anuluj pierwotne żądanie: {subject}…',
  'family.recovery.domain.decisionSubject': 'Decyzja dotycząca pierwotnego żądania: {subject}',
  'family.recovery.domain.confirmedSubject': 'Wynik potwierdzony: {subject}. Wczytywanie bieżącej podróży…',
  'family.recovery.domain.cancelledSubject': 'Pierwotne żądanie anulowane: {subject}. Wczytywanie bieżącej podróży…',
  'family.recovery.domain.reviewCancelled':
    'Twoja próba przeglądu została anulowana. Propozycja pozostaje dostępna. Wczytywanie bieżącej podróży…',
  'family.recovery.domain.reviewApproved':
    'Przegląd propozycji potwierdzony (zatwierdzona): {subject}. Wczytywanie bieżącej podróży…',
  'family.recovery.domain.reviewRejected':
    'Przegląd propozycji potwierdzony (odrzucona): {subject}. Wczytywanie bieżącej podróży…',
  'family.recovery.domain.oldSession':
    'Ta sesja może sprawdzić lub anulować pierwotne żądanie. Ponowne wysłanie wymaga pierwotnej sesji i dozwolonego zapisu.',
  'family.recovery.domain.expenseReviewHelp':
    'Jeśli przegląd już się zakończył, jego decyzja pozostaje. W przeciwnym razie anulowana zostanie tylko twoja próba przeglądu; propozycja pozostanie dostępna.',
  'family.recovery.domain.expenseChangeHelp':
    'Anulować tę zmianę wydatku lub wycofać oczekującą propozycję? Ukończony wydatek pozostaje zapisany. Oryginał jest zachowany do eksportu.',
  'family.recovery.domain.reviewHelp':
    'Anulować twoją próbę przeglądu? Ukończona decyzja pozostaje, a propozycja autora pozostaje niezależna.',
  'family.recovery.domain.fxChangeHelp':
    'Anulować tę zmianę wydatku w obcej walucie lub wycofać oczekującą propozycję? Ukończony wydatek i jego rachunki pozostają zapisane.',
  'family.recovery.domain.bundleChangeHelp':
    'Anulować tę zmianę wydatku i rachunków lub wycofać oczekującą propozycję? Ukończony wydatek i jego rachunki pozostają zapisane.',
  'family.recovery.domain.receiptChangeHelp':
    'Anulować tę zmianę rachunku lub wycofać oczekującą propozycję? Ukończony załącznik pozostaje zapisany.',
  'family.recovery.domain.paymentCancelHelp':
    'Anulować to żądanie? Ukończona płatność, propozycja lub decyzja pozostają zapisane. Wycofanie zapisanej propozycji jest osobną czynnością.',
  'family.recovery.domain.paymentProposed':
    'Propozycja zapisana do przeglądu: {subject}. Bieżące salda zostały odświeżone.',
  'family.recovery.domain.paymentSuperseded':
    'To żądanie nie rozstrzygnęło propozycji. Bieżące salda zostały odświeżone.',
  'family.recovery.domain.paymentApproved': 'Propozycja zatwierdzona: {subject}. Bieżące salda zostały odświeżone.',
  'family.recovery.domain.paymentRejected': 'Propozycja odrzucona: {subject}. Bieżące salda zostały odświeżone.',
  'family.recovery.domain.paymentWithdrawn': 'Propozycja wycofana: {subject}. Bieżące salda zostały odświeżone.',
  'family.recovery.domain.paymentCancelled':
    'Pierwotne żądanie anulowane: {subject}. Bieżące salda zostały odświeżone.',
  'family.recovery.domain.paymentConfirmed': 'Wynik potwierdzony: {subject}. Bieżące salda zostały odświeżone.',
  'family.recovery.domain.packingTitle': 'Decyzje przywracania bagażu',
  'family.recovery.domain.cancelBagQuestion': 'Anulować tę zapisaną zmianę torby?',
  'family.recovery.domain.cancelRestoreQuestion': 'Anulować tę zapisaną próbę przywracania?',
  'family.recovery.domain.bagCancelled':
    'Zapisana zmiana torby została anulowana. Oryginał jest zachowany do eksportu.',
  'family.recovery.domain.restoreCancelled':
    'To zapisane przywracanie zostało anulowane. Oryginał jest zachowany do eksportu.',
  'family.recovery.domain.bagCommitted':
    'Wcześniejsza zmiana torby została już wykonana. Odśwież podróż, aby zobaczyć bieżący stan.',
  'family.recovery.domain.restoreCommitted':
    'Wcześniejsze przywracanie zostało już wykonane. Odśwież podróż, aby zobaczyć bieżący stan.',
  'family.recovery.domain.findParent': 'Znajdź torbę nadrzędną',
  'family.recovery.domain.noParent':
    'Żadna usunięta torba nadrzędna nie wymaga przywrócenia. Zapisana próba pozostaje bez zmian.',
  'family.recovery.domain.parentQuestion': 'Przywrócić torbę nadrzędną {name}?',
  'family.recovery.domain.parentRestore': 'Przywróć torbę nadrzędną',
  'family.recovery.domain.childCommitted': 'Zapisane przywracanie zostało już wykonane.',
  'family.recovery.domain.parentRestored':
    'Torba nadrzędna przywrócona. Pozostałe zapisane przywracanie pozostaje bez zmian.',
  'family.recovery.domain.parentUnknown':
    'Przywracanie torby nadrzędnej jest nierozstrzygnięte; zachowaj pierwotną próbę.',
  'family.recovery.domain.cancelBagRestore': 'Anuluj zapisane przywracanie torby',
  'family.recovery.domain.cancelListRestore': 'Anuluj zapisane przywracanie listy',
  'family.recovery.domain.cancelBagChange': 'Anuluj zapisaną zmianę torby',
  'family.recovery.domain.cancelItemRestore': 'Anuluj zapisane przywracanie przedmiotu',
  'family.recovery.domain.newQuestion': 'Spróbować nowego przywracania z bieżącą podróżą?',
  'family.recovery.domain.prepareNew': 'Przygotuj nowe przywracanie',
  'family.recovery.domain.prepareNewList': 'Przygotuj nowe przywracanie · lista',
  'family.recovery.domain.prepareNewBag': 'Przygotuj nowe przywracanie · torba',
  'family.recovery.domain.prepareNewItem': 'Przygotuj nowe przywracanie · przedmiot',
  'family.recovery.domain.more': 'Więcej zapisanych przywracań',
  'family.recovery.domain.exportHelp': 'Pierwotna zapisana próba pozostaje dostępna do eksportu.',
  'family.recovery.domain.keep': 'Zachowaj bieżącą próbę',
  'family.recovery.domain.refresh': 'Odśwież podróż',

  'family.recovery.title': 'Odzyskiwanie zapisanej pracy',
  'family.recovery.original': 'Oryginalna zapisana praca',
  'family.recovery.check': 'Sprawdź pierwotny zapis',
  'family.recovery.retry': 'Ponów pierwotny zapis',
  'family.recovery.retryCancel': 'Ponów pierwotne anulowanie',
  'family.recovery.inspect': 'Sprawdź zachowaną pracę',
  'family.recovery.notRetryable':
    'Nie można ponowić tej pracy tutaj. Wyeksportuj ją lub otwórz ustawienia Offline; niczego nie usunięto.',
  'family.recovery.unknownSave':
    'Pierwotny zapis nadal jest nierozstrzygnięty i zachowany bez zmian. Ponowienie wysyła to samo pierwotne polecenie.',
  'family.recovery.unknownCancel':
    'Anulowanie jest nierozstrzygnięte. Oryginał pozostaje zachowany; ponowienie powtarza to samo anulowanie.',
  'family.recovery.actionFailed':
    'Nie udało się potwierdzić tej czynności odzyskiwania. Sprawdź lub wyeksportuj zapisany oryginał przed ponowną próbą.',
  'family.recovery.proposed': 'Propozycja została zapisana do przeglądu. Wczytywanie bieżącej podróży…',
  'family.recovery.rejected': 'Propozycja została odrzucona. Wczytywanie bieżącej podróży…',
  'family.recovery.superseded': 'Ta próba przeglądu nie rozstrzygnęła propozycji. Wczytywanie jej bieżącego stanu…',
  'family.recovery.committed': 'Pierwotny zapis został potwierdzony. Wczytywanie bieżącej podróży…',
  'family.recovery.cancelBooking':
    'Pierwotny zapis rezerwacji został anulowany i zarchiwizowany. Wczytywanie bieżącej podróży…',
  'family.recovery.cancelPlanner':
    'Pierwotny zapis miejsca lub wizyty został anulowany i zarchiwizowany. Wczytywanie bieżącej podróży…',
  'family.recovery.cancelRestore':
    'Pierwotne przywracanie zostało anulowane i zarchiwizowane. Wczytywanie bieżącej podróży…',
  'family.recovery.cancelStay': 'Pierwotna zmiana noclegu została anulowana. Wczytywanie bieżącej podróży…',
  'family.recovery.cancelPacking':
    'Zapisana zmiana torby została anulowana i zarchiwizowana. Wczytywanie bieżącej podróży…',
  'family.recovery.draftCancelled': 'Szkic został anulowany lokalnie. Jego oryginalne rachunki pozostają zachowane.',
  'family.recovery.bookingDecision': 'Decyzja dotycząca pierwotnego zapisu rezerwacji',
  'family.recovery.plannerDecision': 'Decyzja dotycząca pierwotnego zapisu miejsca',
  'family.recovery.cancelBookingSave': 'Anuluj pierwotny zapis rezerwacji…',
  'family.recovery.cancelPlannerSave': 'Anuluj pierwotny zapis planera…',
  'family.recovery.bookingCancelHelp':
    'Anulować ten pierwotny zapis rezerwacji? Jeśli został już zapisany, pozostanie zapisany. Oryginał zostanie zachowany do eksportu. Poprawiony zapis należy rozpocząć oddzielnie po odświeżeniu podróży.',
  'family.recovery.plannerCancelHelp':
    'Anulować ten pierwotny zapis miejsca lub wizyty? Jeśli został już zapisany, pozostanie zapisany. Oryginał zostanie zachowany do eksportu. Poprawiony zapis należy rozpocząć oddzielnie po odświeżeniu podróży.',
  'family.recovery.confirmTitle': 'Potwierdź anulowanie pierwotnego zapisu',
  'family.recovery.keep': 'Zachowaj pierwotny zapis',
  'family.recovery.confirm': 'Potwierdź anulowanie',

  'common.save': 'Zapisz',
  'common.showMore': 'Pokaż więcej',
  'common.showLess': 'Pokaż mniej',
  'common.cancel': 'Anuluj',
  'common.clear': 'Wyczyść',
  'common.delete': 'Usuń',
  'common.preview': 'Podgląd',
  'common.edit': 'Edytuj',
  'common.add': 'Dodaj',
  'common.loading': 'Ładowanie...',
  'common.error': 'Błąd',
  'common.unknownError': 'Nieznany błąd',
  'common.tooManyAttempts': 'Zbyt wiele prób. Spróbuj ponownie później.',
  'common.back': 'Wstecz',
  'common.all': 'Wszystko',
  'common.close': 'Zamknij',
  'common.open': 'Otwórz',
  'common.upload': 'Prześlij',
  'common.search': 'Szukaj',
  'common.confirm': 'Potwierdź',
  'common.ok': 'OK',
  'common.yes': 'Tak',
  'common.no': 'Nie',
  'common.or': 'lub',
  'common.none': 'Brak',
  'common.date': 'Data',
  'common.rename': 'Zmień nazwę',
  'common.discardChanges': 'Odrzuć zmiany',
  'common.discard': 'Odrzuć',
  'common.name': 'Nazwa',
  'common.email': 'E-mail',
  'common.password': 'Hasło',
  'common.saving': 'Zapisywanie...',
  'common.expand': 'Rozwiń',
  'common.collapse': 'Zwiń',
  'common.update': 'Aktualizuj',
  'common.change': 'Zmień',
  'common.uploading': 'Przesyłanie...',
  'common.backToPlanning': 'Powrót do planowania',
  'common.reset': 'Resetuj',
  'common.copy': 'Kopiuj',
  'common.copied': 'Skopiowano',
  'common.import': 'Importuj',
  'common.select': 'Wybierz',
  'common.selectAll': 'Zaznacz wszystko',
  'common.deselectAll': 'Odznacz wszystko',
  'common.saved': 'Zapisano',
  'common.justNow': 'przed chwilą',
  'common.hoursAgo': '{count} godz. temu',
  'common.daysAgo': '{count} dn. temu',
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
  'common.success': 'Sukces',
};
export default common;
