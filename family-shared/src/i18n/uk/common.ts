import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Перевірка пропозиції витрати',
  'family.recovery.domain.fx': 'Витрата в іншій валюті',
  'family.recovery.domain.fxReview': 'Перевірка витрати в іншій валюті',
  'family.recovery.domain.receiptReview': 'Перевірка пропозиції чека',
  'family.recovery.domain.bundle': 'Витрата з чеками',
  'family.recovery.domain.bundleReview': 'Перевірка витрати з чеками',
  'family.recovery.domain.nameSubject': 'Початковий запит · {subject}',
  'family.recovery.domain.checkSubject': 'Перевірити початковий результат: {subject}',
  'family.recovery.domain.retrySubject': 'Повторити початковий запит: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Повторити початкове скасування: {subject}',
  'family.recovery.domain.cancelSubject': 'Скасувати початковий запит: {subject}…',
  'family.recovery.domain.decisionSubject': 'Рішення щодо початкового запиту: {subject}',
  'family.recovery.domain.confirmedSubject': 'Результат підтверджено: {subject}. Завантаження поточної подорожі…',
  'family.recovery.domain.cancelledSubject': 'Початковий запит скасовано: {subject}. Завантаження поточної подорожі…',
  'family.recovery.domain.reviewCancelled':
    'Вашу спробу перевірки скасовано. Пропозиція залишається доступною. Завантаження поточної подорожі…',
  'family.recovery.domain.reviewApproved':
    'Перевірку пропозиції підтверджено (схвалено): {subject}. Завантаження поточної подорожі…',
  'family.recovery.domain.reviewRejected':
    'Перевірку пропозиції підтверджено (відхилено): {subject}. Завантаження поточної подорожі…',
  'family.recovery.domain.oldSession':
    'Цей сеанс може перевірити або скасувати початковий запит. Для повторного надсилання потрібні початковий сеанс і дозволені записи.',
  'family.recovery.domain.expenseReviewHelp':
    'Якщо перевірку вже завершено, її рішення залишається чинним. Інакше скасовується лише ваша спроба перевірки; пропозиція залишається доступною.',
  'family.recovery.domain.expenseChangeHelp':
    'Скасувати цю зміну витрати або відкликати очікувану пропозицію? Завершена витрата залишиться збереженою. Оригінал зберігається для експорту.',
  'family.recovery.domain.reviewHelp':
    'Скасувати вашу спробу перевірки? Завершене рішення залишається чинним, а пропозиція автора залишається незалежною.',
  'family.recovery.domain.fxChangeHelp':
    'Скасувати цю зміну витрати в іншій валюті або відкликати очікувану пропозицію? Завершена витрата та її чеки залишаться збереженими.',
  'family.recovery.domain.bundleChangeHelp':
    'Скасувати цю зміну витрати й чеків або відкликати очікувану пропозицію? Завершена витрата та її чеки залишаться збереженими.',
  'family.recovery.domain.receiptChangeHelp':
    'Скасувати цю зміну чека або відкликати очікувану пропозицію? Завершене вкладення залишиться збереженим.',
  'family.recovery.domain.paymentCancelHelp':
    'Скасувати цей запит? Завершений платіж, пропозиція або рішення залишаться збереженими. Відкликання збереженої пропозиції — окрема дія.',
  'family.recovery.domain.paymentProposed': 'Пропозицію збережено для перевірки: {subject}. Поточні баланси оновлено.',
  'family.recovery.domain.paymentSuperseded': 'Цей запит не вирішив пропозицію. Поточні баланси оновлено.',
  'family.recovery.domain.paymentApproved': 'Пропозицію схвалено: {subject}. Поточні баланси оновлено.',
  'family.recovery.domain.paymentRejected': 'Пропозицію відхилено: {subject}. Поточні баланси оновлено.',
  'family.recovery.domain.paymentWithdrawn': 'Пропозицію відкликано: {subject}. Поточні баланси оновлено.',
  'family.recovery.domain.paymentCancelled': 'Початковий запит скасовано: {subject}. Поточні баланси оновлено.',
  'family.recovery.domain.paymentConfirmed': 'Результат підтверджено: {subject}. Поточні баланси оновлено.',
  'family.recovery.domain.packingTitle': 'Рішення щодо відновлення багажу',
  'family.recovery.domain.cancelBagQuestion': 'Скасувати цю збережену зміну сумки?',
  'family.recovery.domain.cancelRestoreQuestion': 'Скасувати цю збережену спробу відновлення?',
  'family.recovery.domain.bagCancelled': 'Збережену зміну сумки скасовано. Оригінал збережено для експорту.',
  'family.recovery.domain.restoreCancelled': 'Це збережене відновлення скасовано. Оригінал збережено для експорту.',
  'family.recovery.domain.bagCommitted':
    'Попередню зміну сумки вже виконано. Оновіть подорож, щоб побачити поточний стан.',
  'family.recovery.domain.restoreCommitted':
    'Попереднє відновлення вже виконано. Оновіть подорож, щоб побачити поточний стан.',
  'family.recovery.domain.findParent': 'Знайти батьківську сумку',
  'family.recovery.domain.noParent':
    'Немає видаленої батьківської сумки для відновлення. Збережена спроба не змінилася.',
  'family.recovery.domain.parentQuestion': 'Відновити батьківську сумку {name}?',
  'family.recovery.domain.parentRestore': 'Відновити батьківську сумку',
  'family.recovery.domain.childCommitted': 'Збережене відновлення вже виконано.',
  'family.recovery.domain.parentRestored': 'Батьківську сумку відновлено. Решта збереженого відновлення не змінилася.',
  'family.recovery.domain.parentUnknown': 'Відновлення батьківської сумки ще не вирішене; збережіть початкову спробу.',
  'family.recovery.domain.cancelBagRestore': 'Скасувати збережене відновлення сумки',
  'family.recovery.domain.cancelListRestore': 'Скасувати збережене відновлення списку',
  'family.recovery.domain.cancelBagChange': 'Скасувати збережену зміну сумки',
  'family.recovery.domain.cancelItemRestore': 'Скасувати збережене відновлення предмета',
  'family.recovery.domain.newQuestion': 'Спробувати нове відновлення з поточною подорожжю?',
  'family.recovery.domain.prepareNew': 'Підготувати нове відновлення',
  'family.recovery.domain.prepareNewList': 'Підготувати нове відновлення · список',
  'family.recovery.domain.prepareNewBag': 'Підготувати нове відновлення · сумка',
  'family.recovery.domain.prepareNewItem': 'Підготувати нове відновлення · предмет',
  'family.recovery.domain.more': 'Інші збережені відновлення',
  'family.recovery.domain.exportHelp': 'Початкова збережена спроба залишається доступною для експорту.',
  'family.recovery.domain.keep': 'Зберегти поточну спробу',
  'family.recovery.domain.refresh': 'Оновити подорож',

  'family.recovery.title': 'Відновлення збереженої роботи',
  'family.recovery.original': 'Початкова збережена робота',
  'family.recovery.check': 'Перевірити початкове збереження',
  'family.recovery.retry': 'Повторити початкове збереження',
  'family.recovery.retryCancel': 'Повторити початкове скасування',
  'family.recovery.inspect': 'Переглянути збережену роботу',
  'family.recovery.notRetryable':
    'Тут не можна повторити цю роботу. Експортуйте її або відкрийте налаштування «Офлайн»; нічого не видалено.',
  'family.recovery.unknownSave':
    'Початкове збереження ще не вирішене й збережене без змін. Повтор надсилає ту саму початкову команду.',
  'family.recovery.unknownCancel': 'Скасування ще не вирішене. Оригінал збережено; повтор виконує те саме скасування.',
  'family.recovery.actionFailed':
    'Не вдалося підтвердити цю дію відновлення. Перевірте або експортуйте збережений оригінал перед новою спробою.',
  'family.recovery.proposed': 'Пропозицію збережено для перевірки. Завантаження поточної подорожі…',
  'family.recovery.rejected': 'Пропозицію відхилено. Завантаження поточної подорожі…',
  'family.recovery.superseded': 'Ця спроба перевірки не вирішила пропозицію. Завантаження її поточного стану…',
  'family.recovery.committed': 'Початкове збереження підтверджено. Завантаження поточної подорожі…',
  'family.recovery.cancelBooking':
    'Початкове збереження бронювання скасовано й архівовано. Завантаження поточної подорожі…',
  'family.recovery.cancelPlanner':
    'Початкове збереження місця або відвідування скасовано й архівовано. Завантаження поточної подорожі…',
  'family.recovery.cancelRestore': 'Початкове відновлення скасовано й архівовано. Завантаження поточної подорожі…',
  'family.recovery.cancelStay': 'Початкову зміну проживання скасовано. Завантаження поточної подорожі…',
  'family.recovery.cancelPacking': 'Збережену зміну сумки скасовано й архівовано. Завантаження поточної подорожі…',
  'family.recovery.draftCancelled': 'Чернетку скасовано локально. Її початкові чеки збережено.',
  'family.recovery.bookingDecision': 'Рішення щодо початкового збереження бронювання',
  'family.recovery.plannerDecision': 'Рішення щодо початкового збереження місця',
  'family.recovery.cancelBookingSave': 'Скасувати початкове збереження бронювання…',
  'family.recovery.cancelPlannerSave': 'Скасувати початкове збереження планувальника…',
  'family.recovery.bookingCancelHelp':
    'Скасувати це початкове збереження бронювання? Якщо його вже виконано, воно залишиться збереженим. Оригінал буде збережено для експорту. Виправлене збереження слід розпочати окремо після оновлення подорожі.',
  'family.recovery.plannerCancelHelp':
    'Скасувати це початкове збереження місця або відвідування? Якщо його вже виконано, воно залишиться збереженим. Оригінал буде збережено для експорту. Виправлене збереження слід розпочати окремо після оновлення подорожі.',
  'family.recovery.confirmTitle': 'Підтвердити скасування початкового збереження',
  'family.recovery.keep': 'Залишити початкове збереження',
  'family.recovery.confirm': 'Підтвердити скасування',

  'common.save': 'Зберегти',
  'common.showMore': 'Показати більше',
  'common.showLess': 'Показати менше',
  'common.cancel': 'Скасувати',
  'common.clear': 'Очистити',
  'common.delete': 'Видалити',
  'common.preview': 'Перегляд',
  'common.edit': 'Редагувати',
  'common.add': 'Додати',
  'common.loading': 'Завантаження...',
  'common.import': 'Імпорт',
  'common.select': 'Вибрати',
  'common.selectAll': 'Вибрати все',
  'common.deselectAll': 'Зняти виділення з усіх',
  'common.error': 'Помилка',
  'common.unknownError': 'Невідома помилка',
  'common.tooManyAttempts': 'Занадто багато спроб. Спробуйте пізніше.',
  'common.back': 'Назад',
  'common.all': 'Все',
  'common.close': 'Закрити',
  'common.open': 'Відкрити',
  'common.upload': 'Завантажити',
  'common.search': 'Пошук',
  'common.confirm': 'Підтвердити',
  'common.ok': 'ОК',
  'common.yes': 'Так',
  'common.no': 'Ні',
  'common.or': 'або',
  'common.none': 'Немає',
  'common.date': 'Дата',
  'common.rename': 'Перейменувати',
  'common.discardChanges': 'Скасувати зміни',
  'common.discard': 'Скасувати',
  'common.name': "Ім'я",
  'common.email': 'Ел. пошта',
  'common.password': 'Пароль',
  'common.saving': 'Збереження...',
  'common.saved': 'Збережено',
  'common.expand': 'Розгорнути',
  'common.collapse': 'Згорнути',
  'common.update': 'Оновити',
  'common.change': 'Змінити',
  'common.uploading': 'Завантаження…',
  'common.backToPlanning': 'Повернутися до планування',
  'common.reset': 'Скинути',
  'common.copy': 'Копіювати',
  'common.copied': 'Скопійовано',
  'common.justNow': 'щойно',
  'common.hoursAgo': '{count} год. тому',
  'common.daysAgo': '{count} дн. тому',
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
  'common.success': 'Успішно',
};
export default common;
