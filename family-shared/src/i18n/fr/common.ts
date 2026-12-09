import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Examen d’une proposition de dépense',
  'family.recovery.domain.fx': 'Dépense dans une autre devise',
  'family.recovery.domain.fxReview': 'Examen d’une dépense dans une autre devise',
  'family.recovery.domain.receiptReview': 'Examen d’une proposition de reçu',
  'family.recovery.domain.bundle': 'Dépense avec reçus',
  'family.recovery.domain.bundleReview': 'Examen d’une dépense avec reçus',
  'family.recovery.domain.nameSubject': 'Demande originale · {subject}',
  'family.recovery.domain.checkSubject': 'Vérifier le résultat original : {subject}',
  'family.recovery.domain.retrySubject': 'Réessayer la demande originale : {subject}',
  'family.recovery.domain.retryCancelSubject': 'Réessayer l’annulation originale : {subject}',
  'family.recovery.domain.cancelSubject': 'Annuler la demande originale : {subject}…',
  'family.recovery.domain.decisionSubject': 'Décision sur la demande originale : {subject}',
  'family.recovery.domain.confirmedSubject': 'Résultat confirmé : {subject}. Chargement du voyage actuel…',
  'family.recovery.domain.cancelledSubject': 'Demande originale annulée : {subject}. Chargement du voyage actuel…',
  'family.recovery.domain.reviewCancelled':
    'Votre tentative d’examen a été annulée. La proposition reste disponible. Chargement du voyage actuel…',
  'family.recovery.domain.reviewApproved':
    'Examen de la proposition confirmé (approuvée) : {subject}. Chargement du voyage actuel…',
  'family.recovery.domain.reviewRejected':
    'Examen de la proposition confirmé (rejetée) : {subject}. Chargement du voyage actuel…',
  'family.recovery.domain.oldSession':
    'Cette connexion peut vérifier ou annuler la demande originale. La renvoyer nécessite sa connexion originale et des écritures autorisées.',
  'family.recovery.domain.expenseReviewHelp':
    'Si cet examen est déjà terminé, sa décision reste en place. Sinon, seule votre tentative d’examen est annulée ; la proposition reste disponible.',
  'family.recovery.domain.expenseChangeHelp':
    'Annuler cette modification de dépense ou retirer sa proposition en attente ? Une dépense finalisée reste enregistrée. Son original est conservé pour l’exportation.',
  'family.recovery.domain.reviewHelp':
    'Annuler votre tentative d’examen ? Une décision finalisée reste en place et la proposition de l’auteur reste indépendante.',
  'family.recovery.domain.fxChangeHelp':
    'Annuler cette modification de dépense en devise étrangère ou retirer sa proposition en attente ? Une dépense finalisée et ses reçus restent enregistrés.',
  'family.recovery.domain.bundleChangeHelp':
    'Annuler cette modification de dépense et de reçus ou retirer sa proposition en attente ? Une dépense finalisée et ses reçus restent enregistrés.',
  'family.recovery.domain.receiptChangeHelp':
    'Annuler cette modification de reçu ou retirer sa proposition en attente ? Une pièce jointe finalisée reste enregistrée.',
  'family.recovery.domain.paymentCancelHelp':
    'Annuler cette demande ? Un paiement, une proposition ou une décision finalisés restent enregistrés. Retirer une proposition enregistrée est une action distincte.',
  'family.recovery.domain.paymentProposed':
    'Proposition enregistrée pour examen : {subject}. Les soldes actuels ont été actualisés.',
  'family.recovery.domain.paymentSuperseded':
    'Cette demande n’a pas statué sur la proposition. Les soldes actuels ont été actualisés.',
  'family.recovery.domain.paymentApproved': 'Proposition approuvée : {subject}. Les soldes actuels ont été actualisés.',
  'family.recovery.domain.paymentRejected': 'Proposition rejetée : {subject}. Les soldes actuels ont été actualisés.',
  'family.recovery.domain.paymentWithdrawn': 'Proposition retirée : {subject}. Les soldes actuels ont été actualisés.',
  'family.recovery.domain.paymentCancelled':
    'Demande originale annulée : {subject}. Les soldes actuels ont été actualisés.',
  'family.recovery.domain.paymentConfirmed': 'Résultat confirmé : {subject}. Les soldes actuels ont été actualisés.',
  'family.recovery.domain.packingTitle': 'Décisions de restauration des bagages',
  'family.recovery.domain.cancelBagQuestion': 'Annuler cette modification enregistrée du bagage ?',
  'family.recovery.domain.cancelRestoreQuestion': 'Annuler cette tentative de restauration enregistrée ?',
  'family.recovery.domain.bagCancelled':
    'La modification enregistrée du bagage a été annulée. Son original est conservé pour l’exportation.',
  'family.recovery.domain.restoreCancelled':
    'Cette restauration enregistrée a été annulée. Son original est conservé pour l’exportation.',
  'family.recovery.domain.bagCommitted':
    'La modification précédente du bagage a déjà été appliquée. Actualisez le voyage pour voir son état actuel.',
  'family.recovery.domain.restoreCommitted':
    'La restauration précédente a déjà été appliquée. Actualisez le voyage pour voir son état actuel.',
  'family.recovery.domain.findParent': 'Trouver le bagage parent',
  'family.recovery.domain.noParent':
    'Aucun bagage parent supprimé ne nécessite de restauration. La tentative enregistrée reste inchangée.',
  'family.recovery.domain.parentQuestion': 'Restaurer le bagage parent {name} ?',
  'family.recovery.domain.parentRestore': 'Restaurer le bagage parent',
  'family.recovery.domain.childCommitted': 'La restauration enregistrée a déjà été appliquée.',
  'family.recovery.domain.parentRestored':
    'Bagage parent restauré. La restauration enregistrée restante reste inchangée.',
  'family.recovery.domain.parentUnknown':
    'La restauration du parent n’est pas résolue ; conservez la tentative originale.',
  'family.recovery.domain.cancelBagRestore': 'Annuler la restauration enregistrée du bagage',
  'family.recovery.domain.cancelListRestore': 'Annuler la restauration enregistrée de la liste',
  'family.recovery.domain.cancelBagChange': 'Annuler la modification enregistrée du bagage',
  'family.recovery.domain.cancelItemRestore': 'Annuler la restauration enregistrée de l’article',
  'family.recovery.domain.newQuestion': 'Essayer une nouvelle restauration avec le voyage actuel ?',
  'family.recovery.domain.prepareNew': 'Préparer une nouvelle restauration',
  'family.recovery.domain.prepareNewList': 'Préparer une nouvelle restauration · liste',
  'family.recovery.domain.prepareNewBag': 'Préparer une nouvelle restauration · bagage',
  'family.recovery.domain.prepareNewItem': 'Préparer une nouvelle restauration · article',
  'family.recovery.domain.more': 'Autres restaurations enregistrées',
  'family.recovery.domain.exportHelp': 'La tentative originale enregistrée reste disponible pour l’exportation.',
  'family.recovery.domain.keep': 'Conserver la tentative actuelle',
  'family.recovery.domain.refresh': 'Actualiser le voyage',

  'family.recovery.title': 'Récupération du travail enregistré',
  'family.recovery.original': 'Travail original enregistré',
  'family.recovery.check': 'Vérifier l’enregistrement original',
  'family.recovery.retry': 'Réessayer l’enregistrement original',
  'family.recovery.retryCancel': 'Réessayer l’annulation originale',
  'family.recovery.inspect': 'Inspecter le travail conservé',
  'family.recovery.notRetryable':
    'Ce travail ne peut pas être réessayé ici. Exportez-le ou ouvrez les paramètres Hors ligne ; rien n’a été supprimé.',
  'family.recovery.unknownSave':
    'L’enregistrement original reste non résolu et conservé sans modification. Réessayer envoie la même commande originale.',
  'family.recovery.unknownCancel':
    'L’annulation reste non résolue. L’original est conservé ; réessayer répète la même annulation.',
  'family.recovery.actionFailed':
    'Cette action de récupération n’a pas pu être confirmée. Inspectez ou exportez l’original enregistré avant de réessayer.',
  'family.recovery.proposed': 'La proposition est enregistrée pour examen. Chargement du voyage actuel…',
  'family.recovery.rejected': 'La proposition a été rejetée. Chargement du voyage actuel…',
  'family.recovery.superseded':
    'Cette tentative d’examen n’a pas statué sur la proposition. Chargement de son état actuel…',
  'family.recovery.committed': 'L’enregistrement original est confirmé. Chargement du voyage actuel…',
  'family.recovery.cancelBooking':
    'L’enregistrement original de la réservation a été annulé et archivé. Chargement du voyage actuel…',
  'family.recovery.cancelPlanner':
    'L’enregistrement original du lieu ou de la visite a été annulé et archivé. Chargement du voyage actuel…',
  'family.recovery.cancelRestore': 'La restauration originale a été annulée et archivée. Chargement du voyage actuel…',
  'family.recovery.cancelStay': 'La modification originale du séjour a été annulée. Chargement du voyage actuel…',
  'family.recovery.cancelPacking':
    'La modification enregistrée du bagage a été annulée et archivée. Chargement du voyage actuel…',
  'family.recovery.draftCancelled': 'Le brouillon a été annulé localement. Ses reçus originaux restent conservés.',
  'family.recovery.bookingDecision': 'Décision sur l’enregistrement original de la réservation',
  'family.recovery.plannerDecision': 'Décision sur l’enregistrement original du lieu',
  'family.recovery.cancelBookingSave': 'Annuler l’enregistrement original de la réservation…',
  'family.recovery.cancelPlannerSave': 'Annuler l’enregistrement original du planificateur…',
  'family.recovery.bookingCancelHelp':
    'Annuler cet enregistrement original de réservation ? S’il a déjà été enregistré, il le restera. L’original sera conservé pour l’exportation. Un enregistrement corrigé devra être lancé séparément après l’actualisation du voyage.',
  'family.recovery.plannerCancelHelp':
    'Annuler cet enregistrement original de lieu ou de visite ? S’il a déjà été enregistré, il le restera. L’original sera conservé pour l’exportation. Un enregistrement corrigé devra être lancé séparément après l’actualisation du voyage.',
  'family.recovery.confirmTitle': 'Confirmer l’annulation de l’enregistrement original',
  'family.recovery.keep': 'Conserver l’enregistrement original',
  'family.recovery.confirm': 'Confirmer l’annulation',

  'common.save': 'Enregistrer',
  'common.showMore': 'Voir plus',
  'common.showLess': 'Voir moins',
  'common.cancel': 'Annuler',
  'common.clear': 'Effacer',
  'common.delete': 'Supprimer',
  'common.preview': 'Aperçu',
  'common.edit': 'Modifier',
  'common.add': 'Ajouter',
  'common.loading': 'Chargement…',
  'common.import': 'Importer',
  'common.select': 'Sélectionner',
  'common.selectAll': 'Tout sélectionner',
  'common.deselectAll': 'Tout désélectionner',
  'common.error': 'Erreur',
  'common.unknownError': 'Erreur inconnue',
  'common.tooManyAttempts': 'Trop de tentatives. Veuillez réessayer plus tard.',
  'common.back': 'Retour',
  'common.all': 'Tout',
  'common.close': 'Fermer',
  'common.open': 'Ouvrir',
  'common.upload': 'Importer',
  'common.search': 'Rechercher',
  'common.confirm': 'Confirmer',
  'common.ok': 'OK',
  'common.yes': 'Oui',
  'common.no': 'Non',
  'common.or': 'ou',
  'common.none': 'Aucun',
  'common.date': 'Date',
  'common.rename': 'Renommer',
  'common.discardChanges': 'Ignorer les modifications',
  'common.discard': 'Ignorer',
  'common.name': 'Nom',
  'common.email': 'E-mail',
  'common.password': 'Mot de passe',
  'common.saving': 'Enregistrement…',
  'common.saved': 'Enregistré',
  'common.expand': 'Développer',
  'common.collapse': 'Réduire',
  'common.update': 'Mettre à jour',
  'common.change': 'Modifier',
  'common.uploading': 'Import en cours…',
  'common.backToPlanning': 'Retour à la planification',
  'common.reset': 'Réinitialiser',
  'common.copy': 'Copier',
  'common.copied': 'Copié',
  'common.justNow': "à l'instant",
  'common.hoursAgo': 'il y a {count}h',
  'common.daysAgo': 'il y a {count}j',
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
  'common.success': 'Succès',
};
export default common;
