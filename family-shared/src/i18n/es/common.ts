import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Revisión de propuesta de gasto',
  'family.recovery.domain.fx': 'Gasto en otra moneda',
  'family.recovery.domain.fxReview': 'Revisión de gasto en otra moneda',
  'family.recovery.domain.receiptReview': 'Revisión de propuesta de recibo',
  'family.recovery.domain.bundle': 'Gasto con recibos',
  'family.recovery.domain.bundleReview': 'Revisión de gasto con recibos',
  'family.recovery.domain.nameSubject': 'Solicitud original · {subject}',
  'family.recovery.domain.checkSubject': 'Consultar resultado original: {subject}',
  'family.recovery.domain.retrySubject': 'Reintentar solicitud original: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Reintentar cancelación original: {subject}',
  'family.recovery.domain.cancelSubject': 'Cancelar solicitud original: {subject}…',
  'family.recovery.domain.decisionSubject': 'Decisión sobre solicitud original: {subject}',
  'family.recovery.domain.confirmedSubject': 'Resultado confirmado: {subject}. Cargando el viaje actual…',
  'family.recovery.domain.cancelledSubject': 'Solicitud original cancelada: {subject}. Cargando el viaje actual…',
  'family.recovery.domain.reviewCancelled':
    'Se canceló tu intento de revisión. La propuesta sigue disponible. Cargando el viaje actual…',
  'family.recovery.domain.reviewApproved':
    'Revisión de propuesta confirmada (aprobada): {subject}. Cargando el viaje actual…',
  'family.recovery.domain.reviewRejected':
    'Revisión de propuesta confirmada (rechazada): {subject}. Cargando el viaje actual…',
  'family.recovery.domain.oldSession':
    'Esta sesión puede consultar o cancelar la solicitud original. Para reenviarla se requiere su sesión original y escrituras habilitadas.',
  'family.recovery.domain.expenseReviewHelp':
    'Si esta revisión ya finalizó, su decisión permanece. De lo contrario solo se cancela tu intento de revisión; la propuesta sigue disponible.',
  'family.recovery.domain.expenseChangeHelp':
    '¿Cancelar este cambio de gasto o retirar su propuesta pendiente? Un gasto completado sigue guardado. Su original se conserva para exportarlo.',
  'family.recovery.domain.reviewHelp':
    '¿Cancelar tu intento de revisión? Una decisión completada permanece y la propuesta de su autor sigue siendo independiente.',
  'family.recovery.domain.fxChangeHelp':
    '¿Cancelar este cambio de gasto en otra moneda o retirar su propuesta pendiente? Un gasto completado y sus recibos siguen guardados.',
  'family.recovery.domain.bundleChangeHelp':
    '¿Cancelar este cambio de gasto y recibos o retirar su propuesta pendiente? Un gasto completado y sus recibos siguen guardados.',
  'family.recovery.domain.receiptChangeHelp':
    '¿Cancelar este cambio de recibo o retirar su propuesta pendiente? Un adjunto completado sigue guardado.',
  'family.recovery.domain.paymentCancelHelp':
    '¿Cancelar esta solicitud? Un pago, propuesta o decisión completados siguen guardados. Retirar una propuesta guardada es una acción separada.',
  'family.recovery.domain.paymentProposed':
    'Propuesta guardada para revisión: {subject}. Los saldos actuales se han actualizado.',
  'family.recovery.domain.paymentSuperseded':
    'Esta solicitud no decidió la propuesta. Los saldos actuales se han actualizado.',
  'family.recovery.domain.paymentApproved': 'Propuesta aprobada: {subject}. Los saldos actuales se han actualizado.',
  'family.recovery.domain.paymentRejected': 'Propuesta rechazada: {subject}. Los saldos actuales se han actualizado.',
  'family.recovery.domain.paymentWithdrawn': 'Propuesta retirada: {subject}. Los saldos actuales se han actualizado.',
  'family.recovery.domain.paymentCancelled':
    'Solicitud original cancelada: {subject}. Los saldos actuales se han actualizado.',
  'family.recovery.domain.paymentConfirmed': 'Resultado confirmado: {subject}. Los saldos actuales se han actualizado.',
  'family.recovery.domain.packingTitle': 'Decisiones de restauración de equipaje',
  'family.recovery.domain.cancelBagQuestion': '¿Cancelar este cambio de equipaje guardado?',
  'family.recovery.domain.cancelRestoreQuestion': '¿Cancelar este intento de restauración guardado?',
  'family.recovery.domain.bagCancelled':
    'Se canceló el cambio de equipaje guardado. Su original se conserva para exportarlo.',
  'family.recovery.domain.restoreCancelled':
    'Se canceló esta restauración guardada. Su original se conserva para exportarlo.',
  'family.recovery.domain.bagCommitted':
    'El cambio anterior de equipaje ya se confirmó. Actualiza el viaje para ver su estado actual.',
  'family.recovery.domain.restoreCommitted':
    'La restauración anterior ya se confirmó. Actualiza el viaje para ver su estado actual.',
  'family.recovery.domain.findParent': 'Buscar bolsa principal',
  'family.recovery.domain.noParent':
    'No hay ninguna bolsa principal eliminada que restaurar. El intento guardado no cambia.',
  'family.recovery.domain.parentQuestion': '¿Restaurar la bolsa principal {name}?',
  'family.recovery.domain.parentRestore': 'Restaurar bolsa principal',
  'family.recovery.domain.childCommitted': 'La restauración guardada ya se confirmó.',
  'family.recovery.domain.parentRestored': 'Bolsa principal restaurada. La restauración guardada restante no cambia.',
  'family.recovery.domain.parentUnknown':
    'La restauración de la bolsa principal sigue sin resolverse; conserva el intento original.',
  'family.recovery.domain.cancelBagRestore': 'Cancelar restauración guardada de bolsa',
  'family.recovery.domain.cancelListRestore': 'Cancelar restauración guardada de lista',
  'family.recovery.domain.cancelBagChange': 'Cancelar cambio guardado de bolsa',
  'family.recovery.domain.cancelItemRestore': 'Cancelar restauración guardada de artículo',
  'family.recovery.domain.newQuestion': '¿Intentar una nueva restauración usando el viaje actual?',
  'family.recovery.domain.prepareNew': 'Preparar nueva restauración',
  'family.recovery.domain.prepareNewList': 'Preparar nueva restauración · lista',
  'family.recovery.domain.prepareNewBag': 'Preparar nueva restauración · bolsa',
  'family.recovery.domain.prepareNewItem': 'Preparar nueva restauración · artículo',
  'family.recovery.domain.more': 'Más restauraciones guardadas',
  'family.recovery.domain.exportHelp': 'El intento original guardado sigue disponible para exportarlo.',
  'family.recovery.domain.keep': 'Conservar intento actual',
  'family.recovery.domain.refresh': 'Actualizar viaje',

  'family.recovery.title': 'Recuperación del trabajo guardado',
  'family.recovery.original': 'Trabajo original guardado',
  'family.recovery.check': 'Consultar guardado original',
  'family.recovery.retry': 'Reintentar guardado original',
  'family.recovery.retryCancel': 'Reintentar cancelación original',
  'family.recovery.inspect': 'Inspeccionar trabajo conservado',
  'family.recovery.notRetryable':
    'Este trabajo no se puede reintentar aquí. Expórtalo o abre los ajustes Sin conexión; no se ha eliminado nada.',
  'family.recovery.unknownSave':
    'El guardado original sigue sin resolverse y se conserva sin cambios. Reintentar envía el mismo comando original.',
  'family.recovery.unknownCancel':
    'La cancelación sigue sin resolverse. El original se conserva; reintentar repite la misma cancelación.',
  'family.recovery.actionFailed':
    'No se pudo confirmar esta acción de recuperación. Inspecciona o exporta el original guardado antes de volver a intentarlo.',
  'family.recovery.proposed': 'La propuesta se ha guardado para revisión. Cargando el viaje actual…',
  'family.recovery.rejected': 'Se rechazó la propuesta. Cargando el viaje actual…',
  'family.recovery.superseded': 'Este intento de revisión no decidió la propuesta. Cargando su estado actual…',
  'family.recovery.committed': 'El guardado original está confirmado. Cargando el viaje actual…',
  'family.recovery.cancelBooking': 'El guardado original de la reserva se canceló y archivó. Cargando el viaje actual…',
  'family.recovery.cancelPlanner':
    'El guardado original del lugar o la visita se canceló y archivó. Cargando el viaje actual…',
  'family.recovery.cancelRestore': 'La restauración original se canceló y archivó. Cargando el viaje actual…',
  'family.recovery.cancelStay': 'Se canceló el cambio original de alojamiento. Cargando el viaje actual…',
  'family.recovery.cancelPacking': 'El cambio de equipaje guardado se canceló y archivó. Cargando el viaje actual…',
  'family.recovery.draftCancelled': 'El borrador se canceló localmente. Sus recibos originales se conservan.',
  'family.recovery.bookingDecision': 'Decisión sobre el guardado original de la reserva',
  'family.recovery.plannerDecision': 'Decisión sobre el guardado original del lugar',
  'family.recovery.cancelBookingSave': 'Cancelar guardado original de la reserva…',
  'family.recovery.cancelPlannerSave': 'Cancelar guardado original del planificador…',
  'family.recovery.bookingCancelHelp':
    '¿Cancelar este guardado original de reserva? Si ya se guardó, seguirá guardado. El original se conservará para exportarlo. El guardado corregido debe iniciarse por separado después de actualizar el viaje.',
  'family.recovery.plannerCancelHelp':
    '¿Cancelar este guardado original de lugar o visita? Si ya se guardó, seguirá guardado. El original se conservará para exportarlo. El guardado corregido debe iniciarse por separado después de actualizar el viaje.',
  'family.recovery.confirmTitle': 'Confirmar cancelación del guardado original',
  'family.recovery.keep': 'Conservar guardado original',
  'family.recovery.confirm': 'Confirmar cancelación',

  'common.save': 'Guardar',
  'common.showMore': 'Ver más',
  'common.showLess': 'Ver menos',
  'common.cancel': 'Cancelar',
  'common.clear': 'Borrar',
  'common.delete': 'Eliminar',
  'common.preview': 'Vista previa',
  'common.edit': 'Editar',
  'common.add': 'Añadir',
  'common.loading': 'Cargando...',
  'common.import': 'Importar',
  'common.select': 'Seleccionar',
  'common.selectAll': 'Seleccionar todo',
  'common.deselectAll': 'Deseleccionar todo',
  'common.error': 'Error',
  'common.unknownError': 'Error desconocido',
  'common.tooManyAttempts': 'Demasiados intentos. Inténtelo de nuevo más tarde.',
  'common.back': 'Atrás',
  'common.all': 'Todo',
  'common.close': 'Cerrar',
  'common.open': 'Abrir',
  'common.upload': 'Subir',
  'common.search': 'Buscar',
  'common.confirm': 'Confirmar',
  'common.ok': 'Aceptar',
  'common.yes': 'Sí',
  'common.no': 'No',
  'common.or': 'o',
  'common.none': 'Ninguno',
  'common.date': 'Fecha',
  'common.rename': 'Renombrar',
  'common.discardChanges': 'Descartar cambios',
  'common.discard': 'Descartar',
  'common.name': 'Nombre',
  'common.email': 'Correo',
  'common.password': 'Contraseña',
  'common.saving': 'Guardando...',
  'common.saved': 'Guardado',
  'common.expand': 'Expandir',
  'common.collapse': 'Contraer',
  'common.update': 'Actualizar',
  'common.change': 'Cambiar',
  'common.uploading': 'Subiendo…',
  'common.backToPlanning': 'Volver a la planificación',
  'common.reset': 'Restablecer',
  'common.copy': 'Copiar',
  'common.copied': 'Copiado',
  'common.justNow': 'justo ahora',
  'common.hoursAgo': 'hace {count}h',
  'common.daysAgo': 'hace {count}d',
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
  'common.errorTitle': 'Algo salió mal',
  'common.errorBody': 'Esta parte de la aplicación dejó de funcionar. Tus viajes siguen en la cuenta familiar.',
  'common.errorPanelTitle': 'No se pudo mostrar esta sección',
  'common.errorPanelBody': 'El resto de la página sigue funcionando.',
  'common.errorRetry': 'Reintentar',
  'common.errorReload': 'Recargar página',
  'common.errorUpdateTitle': 'Hay una nueva versión disponible',
  'common.errorUpdateBody':
    'La aplicación se actualizó mientras esta pestaña estaba abierta. Recarga para obtener la nueva versión.',
  'common.startupFailedTitle': 'No se pudo iniciar la aplicación',
  'common.startupFailedBody': 'No se pudo verificar la sesión familiar. Comprueba tu conexión e inténtalo de nuevo.',
  'common.startupOfflineTitle': 'Parece que no hay conexión',
  'common.startupOfflineBody': 'Vuelve a conectarte e inténtalo de nuevo. Tus viajes siguen en la cuenta familiar.',
  'common.pwaOfflineReady': 'Esta aplicación está lista para funcionar sin conexión',
  'common.success': 'Éxito',
};
export default common;
