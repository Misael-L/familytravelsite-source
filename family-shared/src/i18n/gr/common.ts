import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Έλεγχος πρότασης δαπάνης',
  'family.recovery.domain.fx': 'Δαπάνη σε άλλο νόμισμα',
  'family.recovery.domain.fxReview': 'Έλεγχος δαπάνης σε άλλο νόμισμα',
  'family.recovery.domain.receiptReview': 'Έλεγχος πρότασης απόδειξης',
  'family.recovery.domain.bundle': 'Δαπάνη με αποδείξεις',
  'family.recovery.domain.bundleReview': 'Έλεγχος δαπάνης με αποδείξεις',
  'family.recovery.domain.nameSubject': 'Αρχικό αίτημα · {subject}',
  'family.recovery.domain.checkSubject': 'Έλεγχος αρχικού αποτελέσματος: {subject}',
  'family.recovery.domain.retrySubject': 'Επανάληψη αρχικού αιτήματος: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Επανάληψη αρχικής ακύρωσης: {subject}',
  'family.recovery.domain.cancelSubject': 'Ακύρωση αρχικού αιτήματος: {subject}…',
  'family.recovery.domain.decisionSubject': 'Απόφαση αρχικού αιτήματος: {subject}',
  'family.recovery.domain.confirmedSubject': 'Αποτέλεσμα επιβεβαιώθηκε: {subject}. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.domain.cancelledSubject': 'Αρχικό αίτημα ακυρώθηκε: {subject}. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.domain.reviewCancelled':
    'Η προσπάθεια ελέγχου σας ακυρώθηκε. Η πρόταση παραμένει διαθέσιμη. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.domain.reviewApproved':
    'Έλεγχος πρότασης επιβεβαιώθηκε (εγκρίθηκε): {subject}. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.domain.reviewRejected':
    'Έλεγχος πρότασης επιβεβαιώθηκε (απορρίφθηκε): {subject}. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.domain.oldSession':
    'Αυτή η σύνδεση μπορεί να ελέγξει ή να ακυρώσει το αρχικό αίτημα. Η επανυποβολή απαιτεί την αρχική σύνδεση και εγκεκριμένες εγγραφές.',
  'family.recovery.domain.expenseReviewHelp':
    'Αν αυτός ο έλεγχος ολοκληρώθηκε ήδη, η απόφασή του παραμένει. Διαφορετικά ακυρώνεται μόνο η προσπάθεια ελέγχου σας· η πρόταση παραμένει διαθέσιμη.',
  'family.recovery.domain.expenseChangeHelp':
    'Ακύρωση αυτής της αλλαγής δαπάνης ή απόσυρση της εκκρεμούς πρότασής της; Μια ολοκληρωμένη δαπάνη παραμένει αποθηκευμένη. Το πρωτότυπο διατηρείται για εξαγωγή.',
  'family.recovery.domain.reviewHelp':
    'Ακύρωση της προσπάθειας ελέγχου σας; Μια ολοκληρωμένη απόφαση παραμένει και η πρόταση του συντάκτη παραμένει ανεξάρτητη.',
  'family.recovery.domain.fxChangeHelp':
    'Ακύρωση αυτής της αλλαγής δαπάνης σε ξένο νόμισμα ή απόσυρση της εκκρεμούς πρότασης; Η ολοκληρωμένη δαπάνη και οι αποδείξεις παραμένουν αποθηκευμένες.',
  'family.recovery.domain.bundleChangeHelp':
    'Ακύρωση αυτής της αλλαγής δαπάνης και αποδείξεων ή απόσυρση της εκκρεμούς πρότασης; Η ολοκληρωμένη δαπάνη και οι αποδείξεις παραμένουν αποθηκευμένες.',
  'family.recovery.domain.receiptChangeHelp':
    'Ακύρωση αυτής της αλλαγής απόδειξης ή απόσυρση της εκκρεμούς πρότασης; Ένα ολοκληρωμένο συνημμένο παραμένει αποθηκευμένο.',
  'family.recovery.domain.paymentCancelHelp':
    'Ακύρωση αυτού του αιτήματος; Μια ολοκληρωμένη πληρωμή, πρόταση ή απόφαση παραμένει αποθηκευμένη. Η απόσυρση αποθηκευμένης πρότασης είναι ξεχωριστή ενέργεια.',
  'family.recovery.domain.paymentProposed':
    'Πρόταση αποθηκεύτηκε για έλεγχο: {subject}. Τα τρέχοντα υπόλοιπα ανανεώθηκαν.',
  'family.recovery.domain.paymentSuperseded':
    'Αυτό το αίτημα δεν αποφάσισε την πρόταση. Τα τρέχοντα υπόλοιπα ανανεώθηκαν.',
  'family.recovery.domain.paymentApproved': 'Πρόταση εγκρίθηκε: {subject}. Τα τρέχοντα υπόλοιπα ανανεώθηκαν.',
  'family.recovery.domain.paymentRejected': 'Πρόταση απορρίφθηκε: {subject}. Τα τρέχοντα υπόλοιπα ανανεώθηκαν.',
  'family.recovery.domain.paymentWithdrawn': 'Πρόταση αποσύρθηκε: {subject}. Τα τρέχοντα υπόλοιπα ανανεώθηκαν.',
  'family.recovery.domain.paymentCancelled': 'Αρχικό αίτημα ακυρώθηκε: {subject}. Τα τρέχοντα υπόλοιπα ανανεώθηκαν.',
  'family.recovery.domain.paymentConfirmed': 'Αποτέλεσμα επιβεβαιώθηκε: {subject}. Τα τρέχοντα υπόλοιπα ανανεώθηκαν.',
  'family.recovery.domain.packingTitle': 'Αποφάσεις επαναφοράς αποσκευών',
  'family.recovery.domain.cancelBagQuestion': 'Ακύρωση αυτής της αποθηκευμένης αλλαγής τσάντας;',
  'family.recovery.domain.cancelRestoreQuestion': 'Ακύρωση αυτής της αποθηκευμένης προσπάθειας επαναφοράς;',
  'family.recovery.domain.bagCancelled':
    'Η αποθηκευμένη αλλαγή τσάντας ακυρώθηκε. Το πρωτότυπο διατηρείται για εξαγωγή.',
  'family.recovery.domain.restoreCancelled':
    'Αυτή η αποθηκευμένη επαναφορά ακυρώθηκε. Το πρωτότυπο διατηρείται για εξαγωγή.',
  'family.recovery.domain.bagCommitted':
    'Η προηγούμενη αλλαγή τσάντας έχει ήδη ολοκληρωθεί. Ανανεώστε το ταξίδι για την τρέχουσα κατάσταση.',
  'family.recovery.domain.restoreCommitted':
    'Η προηγούμενη επαναφορά έχει ήδη ολοκληρωθεί. Ανανεώστε το ταξίδι για την τρέχουσα κατάσταση.',
  'family.recovery.domain.findParent': 'Εύρεση γονικής τσάντας',
  'family.recovery.domain.noParent':
    'Καμία διαγραμμένη γονική τσάντα δεν χρειάζεται επαναφορά. Η αποθηκευμένη προσπάθεια παραμένει αμετάβλητη.',
  'family.recovery.domain.parentQuestion': 'Επαναφορά γονικής τσάντας {name};',
  'family.recovery.domain.parentRestore': 'Επαναφορά γονικής τσάντας',
  'family.recovery.domain.childCommitted': 'Η αποθηκευμένη επαναφορά έχει ήδη ολοκληρωθεί.',
  'family.recovery.domain.parentRestored':
    'Η γονική τσάντα επανήλθε. Η υπόλοιπη αποθηκευμένη επαναφορά παραμένει αμετάβλητη.',
  'family.recovery.domain.parentUnknown': 'Η γονική επαναφορά είναι ανεπίλυτη· κρατήστε την αρχική προσπάθεια.',
  'family.recovery.domain.cancelBagRestore': 'Ακύρωση αποθηκευμένης επαναφοράς τσάντας',
  'family.recovery.domain.cancelListRestore': 'Ακύρωση αποθηκευμένης επαναφοράς λίστας',
  'family.recovery.domain.cancelBagChange': 'Ακύρωση αποθηκευμένης αλλαγής τσάντας',
  'family.recovery.domain.cancelItemRestore': 'Ακύρωση αποθηκευμένης επαναφοράς αντικειμένου',
  'family.recovery.domain.newQuestion': 'Δοκιμή νέας επαναφοράς με το τρέχον ταξίδι;',
  'family.recovery.domain.prepareNew': 'Προετοιμασία νέας επαναφοράς',
  'family.recovery.domain.prepareNewList': 'Προετοιμασία νέας επαναφοράς · λίστα',
  'family.recovery.domain.prepareNewBag': 'Προετοιμασία νέας επαναφοράς · τσάντα',
  'family.recovery.domain.prepareNewItem': 'Προετοιμασία νέας επαναφοράς · αντικείμενο',
  'family.recovery.domain.more': 'Περισσότερες αποθηκευμένες επαναφορές',
  'family.recovery.domain.exportHelp': 'Η αρχική αποθηκευμένη προσπάθεια παραμένει διαθέσιμη για εξαγωγή.',
  'family.recovery.domain.keep': 'Διατήρηση τρέχουσας προσπάθειας',
  'family.recovery.domain.refresh': 'Ανανέωση ταξιδιού',

  'family.recovery.title': 'Ανάκτηση αποθηκευμένης εργασίας',
  'family.recovery.original': 'Αρχική αποθηκευμένη εργασία',
  'family.recovery.check': 'Έλεγχος αρχικής αποθήκευσης',
  'family.recovery.retry': 'Επανάληψη αρχικής αποθήκευσης',
  'family.recovery.retryCancel': 'Επανάληψη αρχικής ακύρωσης',
  'family.recovery.inspect': 'Επιθεώρηση διατηρημένης εργασίας',
  'family.recovery.notRetryable':
    'Αυτή η εργασία δεν μπορεί να επαναληφθεί εδώ. Εξαγάγετέ την ή ανοίξτε τις ρυθμίσεις εκτός σύνδεσης· τίποτα δεν αφαιρέθηκε.',
  'family.recovery.unknownSave':
    'Η αρχική αποθήκευση παραμένει ανεπίλυτη και διατηρείται αμετάβλητη. Η επανάληψη στέλνει την ίδια αρχική εντολή.',
  'family.recovery.unknownCancel':
    'Η ακύρωση παραμένει ανεπίλυτη. Το πρωτότυπο διατηρείται· η επανάληψη επαναλαμβάνει την ίδια ακύρωση.',
  'family.recovery.actionFailed':
    'Δεν ήταν δυνατή η επιβεβαίωση αυτής της ενέργειας ανάκτησης. Επιθεωρήστε ή εξαγάγετε το αποθηκευμένο πρωτότυπο πριν δοκιμάσετε ξανά.',
  'family.recovery.proposed': 'Η πρόταση αποθηκεύτηκε για έλεγχο. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.rejected': 'Η πρόταση απορρίφθηκε. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.superseded':
    'Αυτή η προσπάθεια ελέγχου δεν αποφάσισε την πρόταση. Φόρτωση της τρέχουσας κατάστασής της…',
  'family.recovery.committed': 'Η αρχική αποθήκευση επιβεβαιώθηκε. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.cancelBooking':
    'Η αρχική αποθήκευση κράτησης ακυρώθηκε και αρχειοθετήθηκε. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.cancelPlanner':
    'Η αρχική αποθήκευση τόπου ή επίσκεψης ακυρώθηκε και αρχειοθετήθηκε. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.cancelRestore': 'Η αρχική επαναφορά ακυρώθηκε και αρχειοθετήθηκε. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.cancelStay': 'Η αρχική αλλαγή διαμονής ακυρώθηκε. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.cancelPacking':
    'Η αποθηκευμένη αλλαγή αποσκευής ακυρώθηκε και αρχειοθετήθηκε. Φόρτωση του τρέχοντος ταξιδιού…',
  'family.recovery.draftCancelled': 'Το πρόχειρο ακυρώθηκε τοπικά. Οι αρχικές αποδείξεις του διατηρούνται.',
  'family.recovery.bookingDecision': 'Απόφαση αρχικής αποθήκευσης κράτησης',
  'family.recovery.plannerDecision': 'Απόφαση αρχικής αποθήκευσης τόπου',
  'family.recovery.cancelBookingSave': 'Ακύρωση αρχικής αποθήκευσης κράτησης…',
  'family.recovery.cancelPlannerSave': 'Ακύρωση αρχικής αποθήκευσης σχεδιαστή…',
  'family.recovery.bookingCancelHelp':
    'Ακύρωση αυτής της αρχικής αποθήκευσης κράτησης; Αν έχει ήδη αποθηκευτεί, θα παραμείνει αποθηκευμένη. Το πρωτότυπο θα διατηρηθεί για εξαγωγή. Η διορθωμένη αποθήκευση πρέπει να ξεκινήσει ξεχωριστά μετά την ανανέωση του ταξιδιού.',
  'family.recovery.plannerCancelHelp':
    'Ακύρωση αυτής της αρχικής αποθήκευσης τόπου ή επίσκεψης; Αν έχει ήδη αποθηκευτεί, θα παραμείνει αποθηκευμένη. Το πρωτότυπο θα διατηρηθεί για εξαγωγή. Η διορθωμένη αποθήκευση πρέπει να ξεκινήσει ξεχωριστά μετά την ανανέωση του ταξιδιού.',
  'family.recovery.confirmTitle': 'Επιβεβαίωση ακύρωσης αρχικής αποθήκευσης',
  'family.recovery.keep': 'Διατήρηση αρχικής αποθήκευσης',
  'family.recovery.confirm': 'Επιβεβαίωση ακύρωσης',

  'common.save': 'Αποθήκευση',
  'common.showMore': 'Εμφάνιση περισσότερων',
  'common.showLess': 'Εμφάνιση λιγότερων',
  'common.cancel': 'Ακύρωση',
  'common.clear': 'Εκκαθάριση',
  'common.delete': 'Διαγραφή',
  'common.preview': 'Προεπισκόπηση',
  'common.edit': 'Επεξεργασία',
  'common.add': 'Προσθήκη',
  'common.loading': 'Φόρτωση...',
  'common.import': 'Εισαγωγή',
  'common.select': 'Επιλογή',
  'common.selectAll': 'Επιλογή όλων',
  'common.deselectAll': 'Απο-επιλογή όλων',
  'common.error': 'Σφάλμα',
  'common.unknownError': 'Άγνωστο σφάλμα',
  'common.tooManyAttempts': 'Πολλαπλές προσπάθειες. Παρακαλώ δοκιμάστε αργότερα.',
  'common.back': 'Πίσω',
  'common.all': 'Όλα',
  'common.close': 'Κλείσιμο',
  'common.open': 'Άνοιγμα',
  'common.upload': 'Μεταφόρτωση',
  'common.search': 'Αναζήτηση',
  'common.confirm': 'Επιβεβαίωση',
  'common.ok': 'OK',
  'common.yes': 'Ναι',
  'common.no': 'Όχι',
  'common.or': 'ή',
  'common.none': 'Κανένα',
  'common.date': 'Ημερομηνία',
  'common.rename': 'Μετονομασία',
  'common.discardChanges': 'Απόρριψη αλλαγών',
  'common.discard': 'Απόρριψη',
  'common.name': 'Όνομα',
  'common.email': 'Email',
  'common.password': 'Κωδικός',
  'common.saving': 'Αποθήκευση...',
  'common.justNow': 'Μόλις τώρα',
  'common.hoursAgo': '{count} ώρες πρίν',
  'common.daysAgo': '{count} μέρες πρίν',
  'common.saved': 'Αποθηκεύτηκε',
  'common.update': 'Ενημέρωση',
  'common.change': 'Αλλαγή',
  'common.uploading': 'Μεταφόρτωση...',
  'common.backToPlanning': 'Πίσω στον Σχεδιασμό',
  'common.reset': 'Επαναφορά',
  'common.expand': 'Επέκταση',
  'common.collapse': 'Σύμπτυξη',
  'common.copy': 'Αντιγραφή',
  'common.copied': 'Αντιγράφηκε',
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
  'common.success': 'Επιτυχία',
};
export default common;
