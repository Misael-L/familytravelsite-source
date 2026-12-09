import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'مراجعة مقترح مصروف',
  'family.recovery.domain.fx': 'مصروف بعملة أخرى',
  'family.recovery.domain.fxReview': 'مراجعة مصروف بعملة أخرى',
  'family.recovery.domain.receiptReview': 'مراجعة مقترح إيصال',
  'family.recovery.domain.bundle': 'مصروف مع إيصالات',
  'family.recovery.domain.bundleReview': 'مراجعة مصروف مع إيصالات',
  'family.recovery.domain.nameSubject': 'الطلب الأصلي · {subject}',
  'family.recovery.domain.checkSubject': 'التحقق من النتيجة الأصلية: {subject}',
  'family.recovery.domain.retrySubject': 'إعادة محاولة الطلب الأصلي: {subject}',
  'family.recovery.domain.retryCancelSubject': 'إعادة محاولة الإلغاء الأصلي: {subject}',
  'family.recovery.domain.cancelSubject': 'إلغاء الطلب الأصلي: {subject}…',
  'family.recovery.domain.decisionSubject': 'قرار الطلب الأصلي: {subject}',
  'family.recovery.domain.confirmedSubject': 'تم تأكيد النتيجة: {subject}. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.domain.cancelledSubject': 'تم إلغاء الطلب الأصلي: {subject}. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.domain.reviewCancelled':
    'تم إلغاء محاولة مراجعتك. ما زال المقترح متاحًا. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.domain.reviewApproved': 'تم تأكيد مراجعة المقترح (مقبول): {subject}. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.domain.reviewRejected': 'تم تأكيد مراجعة المقترح (مرفوض): {subject}. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.domain.oldSession':
    'يمكن لجلسة الدخول هذه التحقق من الطلب الأصلي أو إلغاؤه. تتطلب إعادة إرساله جلسة دخوله الأصلية وتمكين الكتابة.',
  'family.recovery.domain.expenseReviewHelp':
    'إذا اكتملت هذه المراجعة بالفعل، فسيبقى قرارها قائمًا. وإلا فسيُلغى فقط طلب مراجعتك؛ وسيظل المقترح متاحًا.',
  'family.recovery.domain.expenseChangeHelp':
    'هل تريد إلغاء تغيير المصروف هذا أو سحب مقترحه المعلق؟ يبقى المصروف المكتمل محفوظًا. ويُحتفظ بأصله للتصدير.',
  'family.recovery.domain.reviewHelp':
    'هل تريد إلغاء محاولة مراجعتك؟ يبقى القرار المكتمل قائمًا ويظل مقترح المؤلف مستقلًا.',
  'family.recovery.domain.fxChangeHelp':
    'هل تريد إلغاء تغيير المصروف بعملة أخرى أو سحب مقترحه المعلق؟ يبقى المصروف المكتمل وإيصالاته محفوظين.',
  'family.recovery.domain.bundleChangeHelp':
    'هل تريد إلغاء تغيير المصروف والإيصالات أو سحب مقترحه المعلق؟ يبقى المصروف المكتمل وإيصالاته محفوظين.',
  'family.recovery.domain.receiptChangeHelp':
    'هل تريد إلغاء تغيير الإيصال هذا أو سحب مقترحه المعلق؟ يبقى المرفق المكتمل محفوظًا.',
  'family.recovery.domain.paymentCancelHelp':
    'هل تريد إلغاء هذا الطلب؟ يبقى الدفع أو المقترح أو القرار المكتمل محفوظًا. سحب مقترح محفوظ إجراء منفصل.',
  'family.recovery.domain.paymentProposed': 'تم حفظ المقترح للمراجعة: {subject}. تم تحديث الأرصدة الحالية.',
  'family.recovery.domain.paymentSuperseded': 'لم يحسم هذا الطلب المقترح. تم تحديث الأرصدة الحالية.',
  'family.recovery.domain.paymentApproved': 'تم قبول المقترح: {subject}. تم تحديث الأرصدة الحالية.',
  'family.recovery.domain.paymentRejected': 'تم رفض المقترح: {subject}. تم تحديث الأرصدة الحالية.',
  'family.recovery.domain.paymentWithdrawn': 'تم سحب المقترح: {subject}. تم تحديث الأرصدة الحالية.',
  'family.recovery.domain.paymentCancelled': 'تم إلغاء الطلب الأصلي: {subject}. تم تحديث الأرصدة الحالية.',
  'family.recovery.domain.paymentConfirmed': 'تم تأكيد النتيجة: {subject}. تم تحديث الأرصدة الحالية.',
  'family.recovery.domain.packingTitle': 'قرارات استعادة الأمتعة',
  'family.recovery.domain.cancelBagQuestion': 'هل تريد إلغاء تغيير الحقيبة المحفوظ هذا؟',
  'family.recovery.domain.cancelRestoreQuestion': 'هل تريد إلغاء محاولة الاستعادة المحفوظة هذه؟',
  'family.recovery.domain.bagCancelled': 'تم إلغاء تغيير الحقيبة المحفوظ. ويُحتفظ بأصله للتصدير.',
  'family.recovery.domain.restoreCancelled': 'تم إلغاء هذه الاستعادة المحفوظة. ويُحتفظ بأصلها للتصدير.',
  'family.recovery.domain.bagCommitted': 'تم تنفيذ تغيير الحقيبة السابق بالفعل. حدّث الرحلة لرؤية حالتها الحالية.',
  'family.recovery.domain.restoreCommitted': 'تم تنفيذ الاستعادة السابقة بالفعل. حدّث الرحلة لرؤية حالتها الحالية.',
  'family.recovery.domain.findParent': 'البحث عن الحقيبة الأصل',
  'family.recovery.domain.noParent': 'لا توجد حقيبة أصل محذوفة تحتاج إلى استعادة. المحاولة المحفوظة لم تتغير.',
  'family.recovery.domain.parentQuestion': 'هل تريد استعادة الحقيبة الأصل {name}؟',
  'family.recovery.domain.parentRestore': 'استعادة الحقيبة الأصل',
  'family.recovery.domain.childCommitted': 'تم تنفيذ الاستعادة المحفوظة بالفعل.',
  'family.recovery.domain.parentRestored': 'تمت استعادة الحقيبة الأصل. الاستعادة المحفوظة المتبقية لم تتغير.',
  'family.recovery.domain.parentUnknown': 'لم تُحسم استعادة الحقيبة الأصل؛ احتفظ بالمحاولة الأصلية.',
  'family.recovery.domain.cancelBagRestore': 'إلغاء استعادة الحقيبة المحفوظة',
  'family.recovery.domain.cancelListRestore': 'إلغاء استعادة القائمة المحفوظة',
  'family.recovery.domain.cancelBagChange': 'إلغاء تغيير الحقيبة المحفوظ',
  'family.recovery.domain.cancelItemRestore': 'إلغاء استعادة العنصر المحفوظة',
  'family.recovery.domain.newQuestion': 'هل تريد تجربة استعادة جديدة باستخدام الرحلة الحالية؟',
  'family.recovery.domain.prepareNew': 'تحضير استعادة جديدة',
  'family.recovery.domain.prepareNewList': 'تحضير استعادة جديدة · قائمة',
  'family.recovery.domain.prepareNewBag': 'تحضير استعادة جديدة · حقيبة',
  'family.recovery.domain.prepareNewItem': 'تحضير استعادة جديدة · عنصر',
  'family.recovery.domain.more': 'المزيد من الاستعادات المحفوظة',
  'family.recovery.domain.exportHelp': 'ما زالت المحاولة الأصلية المحفوظة متاحة للتصدير.',
  'family.recovery.domain.keep': 'الإبقاء على المحاولة الحالية',
  'family.recovery.domain.refresh': 'تحديث الرحلة',

  'family.recovery.title': 'استعادة العمل المحفوظ',
  'family.recovery.original': 'العمل الأصلي المحفوظ',
  'family.recovery.check': 'التحقق من الحفظ الأصلي',
  'family.recovery.retry': 'إعادة محاولة الحفظ الأصلي',
  'family.recovery.retryCancel': 'إعادة محاولة الإلغاء الأصلي',
  'family.recovery.inspect': 'فحص العمل المحتفظ به',
  'family.recovery.notRetryable': 'لا يمكن إعادة محاولة هذا العمل هنا. صدّره أو افتح إعدادات دون اتصال؛ لم يُحذف شيء.',
  'family.recovery.unknownSave':
    'لم يُحسم الحفظ الأصلي بعد. تم الاحتفاظ به دون تغيير. ترسل إعادة المحاولة الأمر الأصلي نفسه.',
  'family.recovery.unknownCancel': 'لم يُحسم الإلغاء بعد. ما زال الأصل محفوظًا؛ تكرر إعادة المحاولة الإلغاء نفسه.',
  'family.recovery.actionFailed': 'تعذّر تأكيد إجراء الاستعادة هذا. افحص الأصل المحفوظ أو صدّره قبل المحاولة مجددًا.',
  'family.recovery.proposed': 'تم حفظ المقترح للمراجعة. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.rejected': 'رُفض المقترح. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.superseded': 'لم تحسم محاولة المراجعة هذه المقترح. جارٍ تحميل حالته الحالية…',
  'family.recovery.committed': 'تم تأكيد الحفظ الأصلي. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.cancelBooking': 'تم إلغاء حفظ الحجز الأصلي وأرشفته. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.cancelPlanner': 'تم إلغاء حفظ المكان أو الزيارة الأصلي وأرشفته. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.cancelRestore': 'تم إلغاء الاستعادة الأصلية وأرشفتها. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.cancelStay': 'تم إلغاء تغيير الإقامة الأصلي. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.cancelPacking': 'تم إلغاء تغيير الحقيبة المحفوظ وأرشفته. جارٍ تحميل الرحلة الحالية…',
  'family.recovery.draftCancelled': 'تم إلغاء المسودة محليًا. ما زالت إيصالاتها الأصلية محفوظة.',
  'family.recovery.bookingDecision': 'قرار حفظ الحجز الأصلي',
  'family.recovery.plannerDecision': 'قرار حفظ المكان الأصلي',
  'family.recovery.cancelBookingSave': 'إلغاء حفظ الحجز الأصلي…',
  'family.recovery.cancelPlannerSave': 'إلغاء حفظ المخطط الأصلي…',
  'family.recovery.bookingCancelHelp':
    'هل تريد إلغاء حفظ الحجز الأصلي هذا؟ إذا كان قد حُفظ بالفعل، فسيبقى محفوظًا. سيُحتفظ بالأصل للتصدير. يجب بدء الحفظ المصحح بشكل منفصل بعد تحديث الرحلة.',
  'family.recovery.plannerCancelHelp':
    'هل تريد إلغاء حفظ المكان أو الزيارة الأصلي هذا؟ إذا كان قد حُفظ بالفعل، فسيبقى محفوظًا. سيُحتفظ بالأصل للتصدير. يجب بدء الحفظ المصحح بشكل منفصل بعد تحديث الرحلة.',
  'family.recovery.confirmTitle': 'تأكيد إلغاء الحفظ الأصلي',
  'family.recovery.keep': 'الإبقاء على الحفظ الأصلي',
  'family.recovery.confirm': 'تأكيد الإلغاء',

  'common.save': 'حفظ',
  'common.showMore': 'عرض المزيد',
  'common.showLess': 'عرض أقل',
  'common.cancel': 'إلغاء',
  'common.clear': 'مسح',
  'common.delete': 'حذف',
  'common.preview': 'معاينة',
  'common.edit': 'تعديل',
  'common.add': 'إضافة',
  'common.loading': 'جارٍ التحميل...',
  'common.import': 'استيراد',
  'common.select': 'تحديد',
  'common.selectAll': 'تحديد الكل',
  'common.deselectAll': 'إلغاء تحديد الكل',
  'common.error': 'خطأ',
  'common.unknownError': 'خطأ غير معروف',
  'common.tooManyAttempts': 'محاولات كثيرة جدًا. يرجى المحاولة لاحقًا.',
  'common.back': 'رجوع',
  'common.all': 'الكل',
  'common.close': 'إغلاق',
  'common.open': 'فتح',
  'common.upload': 'رفع',
  'common.search': 'بحث',
  'common.confirm': 'تأكيد',
  'common.ok': 'حسنًا',
  'common.yes': 'نعم',
  'common.no': 'لا',
  'common.or': 'أو',
  'common.none': 'لا شيء',
  'common.date': 'التاريخ',
  'common.rename': 'إعادة تسمية',
  'common.discardChanges': 'تجاهل التغييرات',
  'common.discard': 'تجاهل',
  'common.name': 'الاسم',
  'common.email': 'البريد الإلكتروني',
  'common.password': 'كلمة المرور',
  'common.saving': 'جارٍ الحفظ...',
  'common.saved': 'تم الحفظ',
  'common.update': 'تحديث',
  'common.change': 'تغيير',
  'common.uploading': 'جارٍ الرفع...',
  'common.backToPlanning': 'العودة إلى التخطيط',
  'common.reset': 'إعادة تعيين',
  'common.expand': 'توسيع',
  'common.collapse': 'طي',
  'common.copy': 'نسخ',
  'common.copied': 'تم النسخ',
  'common.justNow': 'just now', // en-fallback
  'common.hoursAgo': '{count}h ago', // en-fallback
  'common.daysAgo': '{count}d ago', // en-fallback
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
  'common.success': 'تم بنجاح',
};
export default common;
