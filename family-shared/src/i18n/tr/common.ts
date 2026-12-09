import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Gider önerisi incelemesi',
  'family.recovery.domain.fx': 'Başka para biriminde gider',
  'family.recovery.domain.fxReview': 'Başka para birimindeki giderin incelemesi',
  'family.recovery.domain.receiptReview': 'Makbuz önerisi incelemesi',
  'family.recovery.domain.bundle': 'Makbuzlu gider',
  'family.recovery.domain.bundleReview': 'Makbuzlu giderin incelemesi',
  'family.recovery.domain.nameSubject': 'Asıl istek · {subject}',
  'family.recovery.domain.checkSubject': 'Asıl sonucu kontrol et: {subject}',
  'family.recovery.domain.retrySubject': 'Asıl isteği yeniden dene: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Asıl iptali yeniden dene: {subject}',
  'family.recovery.domain.cancelSubject': 'Asıl isteği iptal et: {subject}…',
  'family.recovery.domain.decisionSubject': 'Asıl istek kararı: {subject}',
  'family.recovery.domain.confirmedSubject': 'Sonuç doğrulandı: {subject}. Güncel yolculuk yükleniyor…',
  'family.recovery.domain.cancelledSubject': 'Asıl istek iptal edildi: {subject}. Güncel yolculuk yükleniyor…',
  'family.recovery.domain.reviewCancelled':
    'İnceleme girişiminiz iptal edildi. Öneri kullanılabilir durumda. Güncel yolculuk yükleniyor…',
  'family.recovery.domain.reviewApproved':
    'Öneri incelemesi doğrulandı (onaylandı): {subject}. Güncel yolculuk yükleniyor…',
  'family.recovery.domain.reviewRejected':
    'Öneri incelemesi doğrulandı (reddedildi): {subject}. Güncel yolculuk yükleniyor…',
  'family.recovery.domain.oldSession':
    'Bu oturum asıl isteği kontrol edebilir veya iptal edebilir. Yeniden göndermek için asıl oturum ve etkinleştirilmiş yazma işlemleri gerekir.',
  'family.recovery.domain.expenseReviewHelp':
    'Bu inceleme zaten tamamlandıysa kararı geçerli kalır. Aksi hâlde yalnızca inceleme girişiminiz iptal edilir; öneri kullanılabilir kalır.',
  'family.recovery.domain.expenseChangeHelp':
    'Bu gider değişikliği iptal edilsin veya bekleyen önerisi geri çekilsin mi? Tamamlanan gider kayıtlı kalır. Asıl kayıt dışa aktarma için korunur.',
  'family.recovery.domain.reviewHelp':
    'İnceleme girişiminiz iptal edilsin mi? Tamamlanan karar geçerli kalır ve yazarın önerisi bağımsız kalır.',
  'family.recovery.domain.fxChangeHelp':
    'Bu dövizli gider değişikliği iptal edilsin veya bekleyen önerisi geri çekilsin mi? Tamamlanan gider ve makbuzları kayıtlı kalır.',
  'family.recovery.domain.bundleChangeHelp':
    'Bu gider ve makbuz değişikliği iptal edilsin veya bekleyen önerisi geri çekilsin mi? Tamamlanan gider ve makbuzları kayıtlı kalır.',
  'family.recovery.domain.receiptChangeHelp':
    'Bu makbuz değişikliği iptal edilsin veya bekleyen önerisi geri çekilsin mi? Tamamlanan ek kayıtlı kalır.',
  'family.recovery.domain.paymentCancelHelp':
    'Bu istek iptal edilsin mi? Tamamlanan ödeme, öneri veya karar kayıtlı kalır. Kayıtlı bir öneriyi geri çekmek ayrı bir işlemdir.',
  'family.recovery.domain.paymentProposed': 'Öneri inceleme için kaydedildi: {subject}. Güncel bakiyeler yenilendi.',
  'family.recovery.domain.paymentSuperseded': 'Bu istek öneriyi karara bağlamadı. Güncel bakiyeler yenilendi.',
  'family.recovery.domain.paymentApproved': 'Öneri onaylandı: {subject}. Güncel bakiyeler yenilendi.',
  'family.recovery.domain.paymentRejected': 'Öneri reddedildi: {subject}. Güncel bakiyeler yenilendi.',
  'family.recovery.domain.paymentWithdrawn': 'Öneri geri çekildi: {subject}. Güncel bakiyeler yenilendi.',
  'family.recovery.domain.paymentCancelled': 'Asıl istek iptal edildi: {subject}. Güncel bakiyeler yenilendi.',
  'family.recovery.domain.paymentConfirmed': 'Sonuç doğrulandı: {subject}. Güncel bakiyeler yenilendi.',
  'family.recovery.domain.packingTitle': 'Bagaj geri yükleme kararları',
  'family.recovery.domain.cancelBagQuestion': 'Bu kayıtlı çanta değişikliği iptal edilsin mi?',
  'family.recovery.domain.cancelRestoreQuestion': 'Bu kayıtlı geri yükleme girişimi iptal edilsin mi?',
  'family.recovery.domain.bagCancelled':
    'Kayıtlı çanta değişikliği iptal edildi. Asıl kayıt dışa aktarma için korunur.',
  'family.recovery.domain.restoreCancelled':
    'Bu kayıtlı geri yükleme iptal edildi. Asıl kayıt dışa aktarma için korunur.',
  'family.recovery.domain.bagCommitted':
    'Önceki çanta değişikliği zaten uygulandı. Güncel durumunu görmek için yolculuğu yenileyin.',
  'family.recovery.domain.restoreCommitted':
    'Önceki geri yükleme zaten uygulandı. Güncel durumunu görmek için yolculuğu yenileyin.',
  'family.recovery.domain.findParent': 'Üst çantayı bul',
  'family.recovery.domain.noParent': 'Geri yüklenmesi gereken silinmiş üst çanta yok. Kayıtlı girişim değişmedi.',
  'family.recovery.domain.parentQuestion': 'Üst çanta {name} geri yüklensin mi?',
  'family.recovery.domain.parentRestore': 'Üst çantayı geri yükle',
  'family.recovery.domain.childCommitted': 'Kayıtlı geri yükleme zaten uygulandı.',
  'family.recovery.domain.parentRestored': 'Üst çanta geri yüklendi. Kalan kayıtlı geri yükleme değişmedi.',
  'family.recovery.domain.parentUnknown': 'Üst geri yükleme çözümlenmedi; asıl girişimi koruyun.',
  'family.recovery.domain.cancelBagRestore': 'Kayıtlı çanta geri yüklemesini iptal et',
  'family.recovery.domain.cancelListRestore': 'Kayıtlı liste geri yüklemesini iptal et',
  'family.recovery.domain.cancelBagChange': 'Kayıtlı çanta değişikliğini iptal et',
  'family.recovery.domain.cancelItemRestore': 'Kayıtlı öğe geri yüklemesini iptal et',
  'family.recovery.domain.newQuestion': 'Güncel yolculukla yeni bir geri yükleme denensin mi?',
  'family.recovery.domain.prepareNew': 'Yeni geri yükleme hazırla',
  'family.recovery.domain.prepareNewList': 'Yeni geri yükleme hazırla · liste',
  'family.recovery.domain.prepareNewBag': 'Yeni geri yükleme hazırla · çanta',
  'family.recovery.domain.prepareNewItem': 'Yeni geri yükleme hazırla · öğe',
  'family.recovery.domain.more': 'Diğer kayıtlı geri yüklemeler',
  'family.recovery.domain.exportHelp': 'Asıl kayıtlı girişim dışa aktarma için kullanılabilir kalır.',
  'family.recovery.domain.keep': 'Mevcut girişimi koru',
  'family.recovery.domain.refresh': 'Yolculuğu yenile',

  'family.recovery.title': 'Kayıtlı çalışmayı kurtarma',
  'family.recovery.original': 'Asıl kayıtlı çalışma',
  'family.recovery.check': 'Asıl kaydı kontrol et',
  'family.recovery.retry': 'Asıl kaydı yeniden dene',
  'family.recovery.retryCancel': 'Asıl iptali yeniden dene',
  'family.recovery.inspect': 'Korunan çalışmayı incele',
  'family.recovery.notRetryable':
    'Bu çalışma burada yeniden denenemez. Dışa aktarın veya Çevrimdışı ayarlarını açın; hiçbir şey kaldırılmadı.',
  'family.recovery.unknownSave':
    'Asıl kayıt hâlâ çözümlenmedi ve değiştirilmeden korunuyor. Yeniden denemek aynı asıl komutu gönderir.',
  'family.recovery.unknownCancel': 'İptal çözümlenmedi. Asıl kayıt korunuyor; yeniden denemek aynı iptali tekrarlar.',
  'family.recovery.actionFailed':
    'Bu kurtarma işlemi doğrulanamadı. Yeniden denemeden önce kayıtlı asıl çalışmayı inceleyin veya dışa aktarın.',
  'family.recovery.proposed': 'Öneri inceleme için kaydedildi. Güncel yolculuk yükleniyor…',
  'family.recovery.rejected': 'Öneri reddedildi. Güncel yolculuk yükleniyor…',
  'family.recovery.superseded': 'Bu inceleme girişimi öneriyi karara bağlamadı. Güncel durumu yükleniyor…',
  'family.recovery.committed': 'Asıl kayıt doğrulandı. Güncel yolculuk yükleniyor…',
  'family.recovery.cancelBooking': 'Asıl rezervasyon kaydı iptal edildi ve arşivlendi. Güncel yolculuk yükleniyor…',
  'family.recovery.cancelPlanner':
    'Asıl yer veya ziyaret kaydı iptal edildi ve arşivlendi. Güncel yolculuk yükleniyor…',
  'family.recovery.cancelRestore': 'Asıl geri yükleme iptal edildi ve arşivlendi. Güncel yolculuk yükleniyor…',
  'family.recovery.cancelStay': 'Asıl konaklama değişikliği iptal edildi. Güncel yolculuk yükleniyor…',
  'family.recovery.cancelPacking': 'Kayıtlı çanta değişikliği iptal edildi ve arşivlendi. Güncel yolculuk yükleniyor…',
  'family.recovery.draftCancelled': 'Taslak yerel olarak iptal edildi. Asıl makbuzları korunuyor.',
  'family.recovery.bookingDecision': 'Asıl rezervasyon kaydı kararı',
  'family.recovery.plannerDecision': 'Asıl yer kaydı kararı',
  'family.recovery.cancelBookingSave': 'Asıl rezervasyon kaydını iptal et…',
  'family.recovery.cancelPlannerSave': 'Asıl planlayıcı kaydını iptal et…',
  'family.recovery.bookingCancelHelp':
    'Bu asıl rezervasyon kaydı iptal edilsin mi? Zaten kaydedildiyse kayıtlı kalır. Asıl çalışma dışa aktarma için korunur. Düzeltilmiş kayıt, yolculuk yenilendikten sonra ayrı olarak başlatılmalıdır.',
  'family.recovery.plannerCancelHelp':
    'Bu asıl yer veya ziyaret kaydı iptal edilsin mi? Zaten kaydedildiyse kayıtlı kalır. Asıl çalışma dışa aktarma için korunur. Düzeltilmiş kayıt, yolculuk yenilendikten sonra ayrı olarak başlatılmalıdır.',
  'family.recovery.confirmTitle': 'Asıl kaydın iptalini onayla',
  'family.recovery.keep': 'Asıl kaydı koru',
  'family.recovery.confirm': 'İptali onayla',

  'common.save': 'Kaydet',
  'common.showMore': 'Daha fazla göster',
  'common.showLess': 'Daha az göster',
  'common.cancel': 'İptal',
  'common.clear': 'Temizle',
  'common.delete': 'Sil',
  'common.preview': 'Önizleme',
  'common.edit': 'Düzenle',
  'common.add': 'Ekle',
  'common.loading': 'Yükleniyor...',
  'common.import': 'İçe aktar',
  'common.select': 'Seç',
  'common.selectAll': 'Tümünü seç',
  'common.deselectAll': 'Seçimi kaldır',
  'common.error': 'Hata',
  'common.unknownError': 'Bilinmeyen hata',
  'common.tooManyAttempts': 'Çok fazla deneme. Lütfen daha sonra tekrar deneyin.',
  'common.back': 'Geri',
  'common.all': 'Tümü',
  'common.close': 'Kapat',
  'common.open': 'Aç',
  'common.upload': 'Yükle',
  'common.search': 'Ara',
  'common.confirm': 'Onayla',
  'common.ok': 'Tamam',
  'common.yes': 'Evet',
  'common.no': 'Hayır',
  'common.or': 'veya',
  'common.none': 'Yok',
  'common.date': 'Tarih',
  'common.rename': 'Yeniden adlandır',
  'common.discardChanges': 'Değişiklikleri iptal et',
  'common.discard': 'Vazgeç',
  'common.name': 'Ad',
  'common.email': 'E-posta',
  'common.password': 'Şifre',
  'common.saving': 'Kaydediliyor...',
  'common.justNow': 'az önce',
  'common.hoursAgo': '{count} sa. önce',
  'common.daysAgo': '{count} gün önce',
  'common.saved': 'Kaydedildi',
  'common.update': 'Güncelle',
  'common.change': 'Değiştir',
  'common.uploading': 'Yükleniyor…',
  'common.backToPlanning': 'Planlamaya dön',
  'common.reset': 'Sıfırla',
  'common.expand': 'Genişlet',
  'common.collapse': 'Daralt',
  'common.copy': 'Kopyala',
  'common.copied': 'Kopyalandı',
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
  'common.success': 'Başarılı',
};
export default common;
