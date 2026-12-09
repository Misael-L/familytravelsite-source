import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Проверка предложения расхода',
  'family.recovery.domain.fx': 'Расход в другой валюте',
  'family.recovery.domain.fxReview': 'Проверка расхода в другой валюте',
  'family.recovery.domain.receiptReview': 'Проверка предложения чека',
  'family.recovery.domain.bundle': 'Расход с чеками',
  'family.recovery.domain.bundleReview': 'Проверка расхода с чеками',
  'family.recovery.domain.nameSubject': 'Исходный запрос · {subject}',
  'family.recovery.domain.checkSubject': 'Проверить исходный результат: {subject}',
  'family.recovery.domain.retrySubject': 'Повторить исходный запрос: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Повторить исходную отмену: {subject}',
  'family.recovery.domain.cancelSubject': 'Отменить исходный запрос: {subject}…',
  'family.recovery.domain.decisionSubject': 'Решение по исходному запросу: {subject}',
  'family.recovery.domain.confirmedSubject': 'Результат подтверждён: {subject}. Загрузка текущей поездки…',
  'family.recovery.domain.cancelledSubject': 'Исходный запрос отменён: {subject}. Загрузка текущей поездки…',
  'family.recovery.domain.reviewCancelled':
    'Ваша попытка проверки отменена. Предложение остаётся доступным. Загрузка текущей поездки…',
  'family.recovery.domain.reviewApproved':
    'Проверка предложения подтверждена (одобрено): {subject}. Загрузка текущей поездки…',
  'family.recovery.domain.reviewRejected':
    'Проверка предложения подтверждена (отклонено): {subject}. Загрузка текущей поездки…',
  'family.recovery.domain.oldSession':
    'Этот сеанс может проверить или отменить исходный запрос. Для повторной отправки нужны исходный сеанс и разрешённые операции записи.',
  'family.recovery.domain.expenseReviewHelp':
    'Если проверка уже завершена, её решение остаётся в силе. Иначе отменяется только ваша попытка проверки; предложение остаётся доступным.',
  'family.recovery.domain.expenseChangeHelp':
    'Отменить это изменение расхода или отозвать ожидающее предложение? Завершённый расход останется сохранённым. Оригинал сохраняется для экспорта.',
  'family.recovery.domain.reviewHelp':
    'Отменить вашу попытку проверки? Завершённое решение остаётся в силе, а предложение автора остаётся независимым.',
  'family.recovery.domain.fxChangeHelp':
    'Отменить это изменение расхода в другой валюте или отозвать ожидающее предложение? Завершённый расход и его чеки останутся сохранёнными.',
  'family.recovery.domain.bundleChangeHelp':
    'Отменить это изменение расхода и чеков или отозвать ожидающее предложение? Завершённый расход и его чеки останутся сохранёнными.',
  'family.recovery.domain.receiptChangeHelp':
    'Отменить это изменение чека или отозвать ожидающее предложение? Завершённое вложение останется сохранённым.',
  'family.recovery.domain.paymentCancelHelp':
    'Отменить этот запрос? Завершённый платёж, предложение или решение останутся сохранёнными. Отзыв сохранённого предложения — отдельное действие.',
  'family.recovery.domain.paymentProposed': 'Предложение сохранено для проверки: {subject}. Текущие балансы обновлены.',
  'family.recovery.domain.paymentSuperseded': 'Этот запрос не решил судьбу предложения. Текущие балансы обновлены.',
  'family.recovery.domain.paymentApproved': 'Предложение одобрено: {subject}. Текущие балансы обновлены.',
  'family.recovery.domain.paymentRejected': 'Предложение отклонено: {subject}. Текущие балансы обновлены.',
  'family.recovery.domain.paymentWithdrawn': 'Предложение отозвано: {subject}. Текущие балансы обновлены.',
  'family.recovery.domain.paymentCancelled': 'Исходный запрос отменён: {subject}. Текущие балансы обновлены.',
  'family.recovery.domain.paymentConfirmed': 'Результат подтверждён: {subject}. Текущие балансы обновлены.',
  'family.recovery.domain.packingTitle': 'Решения по восстановлению багажа',
  'family.recovery.domain.cancelBagQuestion': 'Отменить это сохранённое изменение сумки?',
  'family.recovery.domain.cancelRestoreQuestion': 'Отменить эту сохранённую попытку восстановления?',
  'family.recovery.domain.bagCancelled': 'Сохранённое изменение сумки отменено. Оригинал сохранён для экспорта.',
  'family.recovery.domain.restoreCancelled': 'Это сохранённое восстановление отменено. Оригинал сохранён для экспорта.',
  'family.recovery.domain.bagCommitted':
    'Предыдущее изменение сумки уже выполнено. Обновите поездку, чтобы увидеть текущее состояние.',
  'family.recovery.domain.restoreCommitted':
    'Предыдущее восстановление уже выполнено. Обновите поездку, чтобы увидеть текущее состояние.',
  'family.recovery.domain.findParent': 'Найти родительскую сумку',
  'family.recovery.domain.noParent':
    'Нет удалённой родительской сумки для восстановления. Сохранённая попытка не изменилась.',
  'family.recovery.domain.parentQuestion': 'Восстановить родительскую сумку {name}?',
  'family.recovery.domain.parentRestore': 'Восстановить родительскую сумку',
  'family.recovery.domain.childCommitted': 'Сохранённое восстановление уже выполнено.',
  'family.recovery.domain.parentRestored':
    'Родительская сумка восстановлена. Оставшееся сохранённое восстановление не изменилось.',
  'family.recovery.domain.parentUnknown': 'Восстановление родительской сумки не разрешено; сохраните исходную попытку.',
  'family.recovery.domain.cancelBagRestore': 'Отменить сохранённое восстановление сумки',
  'family.recovery.domain.cancelListRestore': 'Отменить сохранённое восстановление списка',
  'family.recovery.domain.cancelBagChange': 'Отменить сохранённое изменение сумки',
  'family.recovery.domain.cancelItemRestore': 'Отменить сохранённое восстановление предмета',
  'family.recovery.domain.newQuestion': 'Попробовать новое восстановление с текущей поездкой?',
  'family.recovery.domain.prepareNew': 'Подготовить новое восстановление',
  'family.recovery.domain.prepareNewList': 'Подготовить новое восстановление · список',
  'family.recovery.domain.prepareNewBag': 'Подготовить новое восстановление · сумка',
  'family.recovery.domain.prepareNewItem': 'Подготовить новое восстановление · предмет',
  'family.recovery.domain.more': 'Другие сохранённые восстановления',
  'family.recovery.domain.exportHelp': 'Исходная сохранённая попытка остаётся доступной для экспорта.',
  'family.recovery.domain.keep': 'Сохранить текущую попытку',
  'family.recovery.domain.refresh': 'Обновить поездку',

  'family.recovery.title': 'Восстановление сохранённой работы',
  'family.recovery.original': 'Исходная сохранённая работа',
  'family.recovery.check': 'Проверить исходное сохранение',
  'family.recovery.retry': 'Повторить исходное сохранение',
  'family.recovery.retryCancel': 'Повторить исходную отмену',
  'family.recovery.inspect': 'Проверить сохранённую работу',
  'family.recovery.notRetryable':
    'Здесь нельзя повторить эту работу. Экспортируйте её или откройте настройки «Офлайн»; ничего не удалено.',
  'family.recovery.unknownSave':
    'Исходное сохранение всё ещё не разрешено и сохранено без изменений. Повтор отправляет ту же исходную команду.',
  'family.recovery.unknownCancel': 'Отмена не разрешена. Оригинал сохранён; повтор выполняет ту же отмену.',
  'family.recovery.actionFailed':
    'Не удалось подтвердить это действие восстановления. Проверьте или экспортируйте сохранённый оригинал перед новой попыткой.',
  'family.recovery.proposed': 'Предложение сохранено для проверки. Загрузка текущей поездки…',
  'family.recovery.rejected': 'Предложение отклонено. Загрузка текущей поездки…',
  'family.recovery.superseded': 'Эта попытка проверки не решила судьбу предложения. Загрузка его текущего состояния…',
  'family.recovery.committed': 'Исходное сохранение подтверждено. Загрузка текущей поездки…',
  'family.recovery.cancelBooking':
    'Исходное сохранение бронирования отменено и архивировано. Загрузка текущей поездки…',
  'family.recovery.cancelPlanner':
    'Исходное сохранение места или посещения отменено и архивировано. Загрузка текущей поездки…',
  'family.recovery.cancelRestore': 'Исходное восстановление отменено и архивировано. Загрузка текущей поездки…',
  'family.recovery.cancelStay': 'Исходное изменение проживания отменено. Загрузка текущей поездки…',
  'family.recovery.cancelPacking': 'Сохранённое изменение сумки отменено и архивировано. Загрузка текущей поездки…',
  'family.recovery.draftCancelled': 'Черновик отменён локально. Его исходные чеки сохранены.',
  'family.recovery.bookingDecision': 'Решение по исходному сохранению бронирования',
  'family.recovery.plannerDecision': 'Решение по исходному сохранению места',
  'family.recovery.cancelBookingSave': 'Отменить исходное сохранение бронирования…',
  'family.recovery.cancelPlannerSave': 'Отменить исходное сохранение планировщика…',
  'family.recovery.bookingCancelHelp':
    'Отменить это исходное сохранение бронирования? Если оно уже выполнено, оно останется сохранённым. Оригинал будет сохранён для экспорта. Исправленное сохранение нужно начать отдельно после обновления поездки.',
  'family.recovery.plannerCancelHelp':
    'Отменить это исходное сохранение места или посещения? Если оно уже выполнено, оно останется сохранённым. Оригинал будет сохранён для экспорта. Исправленное сохранение нужно начать отдельно после обновления поездки.',
  'family.recovery.confirmTitle': 'Подтвердить отмену исходного сохранения',
  'family.recovery.keep': 'Оставить исходное сохранение',
  'family.recovery.confirm': 'Подтвердить отмену',

  'common.save': 'Сохранить',
  'common.showMore': 'Показать больше',
  'common.showLess': 'Показать меньше',
  'common.cancel': 'Отмена',
  'common.clear': 'Очистить',
  'common.delete': 'Удалить',
  'common.preview': 'Предпросмотр',
  'common.edit': 'Редактировать',
  'common.add': 'Добавить',
  'common.loading': 'Загрузка...',
  'common.import': 'Импорт',
  'common.select': 'Выбрать',
  'common.selectAll': 'Выбрать всё',
  'common.deselectAll': 'Снять выделение со всех',
  'common.error': 'Ошибка',
  'common.unknownError': 'Неизвестная ошибка',
  'common.tooManyAttempts': 'Слишком много попыток. Попробуйте позже.',
  'common.back': 'Назад',
  'common.all': 'Все',
  'common.close': 'Закрыть',
  'common.open': 'Открыть',
  'common.upload': 'Загрузить',
  'common.search': 'Поиск',
  'common.confirm': 'Подтвердить',
  'common.ok': 'ОК',
  'common.yes': 'Да',
  'common.no': 'Нет',
  'common.or': 'или',
  'common.none': 'Нет',
  'common.date': 'Дата',
  'common.rename': 'Переименовать',
  'common.discardChanges': 'Отменить изменения',
  'common.discard': 'Отменить',
  'common.name': 'Имя',
  'common.email': 'Эл. почта',
  'common.password': 'Пароль',
  'common.saving': 'Сохранение...',
  'common.saved': 'Сохранено',
  'common.expand': 'Развернуть',
  'common.collapse': 'Свернуть',
  'common.update': 'Обновить',
  'common.change': 'Изменить',
  'common.uploading': 'Загрузка…',
  'common.backToPlanning': 'Вернуться к планированию',
  'common.reset': 'Сбросить',
  'common.copy': 'Копировать',
  'common.copied': 'Скопировано',
  'common.justNow': 'только что',
  'common.hoursAgo': '{count} ч назад',
  'common.daysAgo': '{count} д назад',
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
  'common.success': 'Успешно',
};
export default common;
