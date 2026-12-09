import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Revisão de proposta de despesa',
  'family.recovery.domain.fx': 'Despesa em outra moeda',
  'family.recovery.domain.fxReview': 'Revisão de despesa em outra moeda',
  'family.recovery.domain.receiptReview': 'Revisão de proposta de recibo',
  'family.recovery.domain.bundle': 'Despesa com recibos',
  'family.recovery.domain.bundleReview': 'Revisão de despesa com recibos',
  'family.recovery.domain.nameSubject': 'Solicitação original · {subject}',
  'family.recovery.domain.checkSubject': 'Verificar resultado original: {subject}',
  'family.recovery.domain.retrySubject': 'Tentar solicitação original novamente: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Tentar cancelamento original novamente: {subject}',
  'family.recovery.domain.cancelSubject': 'Cancelar solicitação original: {subject}…',
  'family.recovery.domain.decisionSubject': 'Decisão sobre solicitação original: {subject}',
  'family.recovery.domain.confirmedSubject': 'Resultado confirmado: {subject}. Carregando a viagem atual…',
  'family.recovery.domain.cancelledSubject': 'Solicitação original cancelada: {subject}. Carregando a viagem atual…',
  'family.recovery.domain.reviewCancelled':
    'Sua tentativa de revisão foi cancelada. A proposta continua disponível. Carregando a viagem atual…',
  'family.recovery.domain.reviewApproved':
    'Revisão da proposta confirmada (aprovada): {subject}. Carregando a viagem atual…',
  'family.recovery.domain.reviewRejected':
    'Revisão da proposta confirmada (rejeitada): {subject}. Carregando a viagem atual…',
  'family.recovery.domain.oldSession':
    'Esta sessão pode verificar ou cancelar a solicitação original. Reenviá-la exige a sessão original e gravações habilitadas.',
  'family.recovery.domain.expenseReviewHelp':
    'Se esta revisão já terminou, sua decisão permanece. Caso contrário, apenas sua tentativa de revisão será cancelada; a proposta continua disponível.',
  'family.recovery.domain.expenseChangeHelp':
    'Cancelar esta alteração de despesa ou retirar sua proposta pendente? Uma despesa concluída continua salva. O original é preservado para exportação.',
  'family.recovery.domain.reviewHelp':
    'Cancelar sua tentativa de revisão? Uma decisão concluída permanece e a proposta do autor continua independente.',
  'family.recovery.domain.fxChangeHelp':
    'Cancelar esta alteração de despesa em moeda estrangeira ou retirar sua proposta pendente? Uma despesa concluída e seus recibos continuam salvos.',
  'family.recovery.domain.bundleChangeHelp':
    'Cancelar esta alteração de despesa e recibos ou retirar sua proposta pendente? Uma despesa concluída e seus recibos continuam salvos.',
  'family.recovery.domain.receiptChangeHelp':
    'Cancelar esta alteração de recibo ou retirar sua proposta pendente? Um anexo concluído continua salvo.',
  'family.recovery.domain.paymentCancelHelp':
    'Cancelar esta solicitação? Um pagamento, proposta ou decisão concluídos continuam salvos. Retirar uma proposta salva é uma ação separada.',
  'family.recovery.domain.paymentProposed':
    'Proposta salva para revisão: {subject}. Os saldos atuais foram atualizados.',
  'family.recovery.domain.paymentSuperseded':
    'Esta solicitação não decidiu a proposta. Os saldos atuais foram atualizados.',
  'family.recovery.domain.paymentApproved': 'Proposta aprovada: {subject}. Os saldos atuais foram atualizados.',
  'family.recovery.domain.paymentRejected': 'Proposta rejeitada: {subject}. Os saldos atuais foram atualizados.',
  'family.recovery.domain.paymentWithdrawn': 'Proposta retirada: {subject}. Os saldos atuais foram atualizados.',
  'family.recovery.domain.paymentCancelled':
    'Solicitação original cancelada: {subject}. Os saldos atuais foram atualizados.',
  'family.recovery.domain.paymentConfirmed': 'Resultado confirmado: {subject}. Os saldos atuais foram atualizados.',
  'family.recovery.domain.packingTitle': 'Decisões de restauração de bagagem',
  'family.recovery.domain.cancelBagQuestion': 'Cancelar esta alteração salva da bagagem?',
  'family.recovery.domain.cancelRestoreQuestion': 'Cancelar esta tentativa de restauração salva?',
  'family.recovery.domain.bagCancelled':
    'A alteração salva da bagagem foi cancelada. O original é preservado para exportação.',
  'family.recovery.domain.restoreCancelled':
    'Esta restauração salva foi cancelada. O original é preservado para exportação.',
  'family.recovery.domain.bagCommitted':
    'A alteração anterior da bagagem já foi aplicada. Atualize a viagem para ver seu estado atual.',
  'family.recovery.domain.restoreCommitted':
    'A restauração anterior já foi aplicada. Atualize a viagem para ver seu estado atual.',
  'family.recovery.domain.findParent': 'Encontrar bagagem principal',
  'family.recovery.domain.noParent':
    'Nenhuma bagagem principal excluída precisa ser restaurada. A tentativa salva não muda.',
  'family.recovery.domain.parentQuestion': 'Restaurar a bagagem principal {name}?',
  'family.recovery.domain.parentRestore': 'Restaurar bagagem principal',
  'family.recovery.domain.childCommitted': 'A restauração salva já foi aplicada.',
  'family.recovery.domain.parentRestored': 'Bagagem principal restaurada. A restauração salva restante não muda.',
  'family.recovery.domain.parentUnknown':
    'A restauração da bagagem principal está sem resolução; mantenha a tentativa original.',
  'family.recovery.domain.cancelBagRestore': 'Cancelar restauração salva de bagagem',
  'family.recovery.domain.cancelListRestore': 'Cancelar restauração salva de lista',
  'family.recovery.domain.cancelBagChange': 'Cancelar alteração salva de bagagem',
  'family.recovery.domain.cancelItemRestore': 'Cancelar restauração salva de item',
  'family.recovery.domain.newQuestion': 'Tentar uma nova restauração usando a viagem atual?',
  'family.recovery.domain.prepareNew': 'Preparar nova restauração',
  'family.recovery.domain.prepareNewList': 'Preparar nova restauração · lista',
  'family.recovery.domain.prepareNewBag': 'Preparar nova restauração · bagagem',
  'family.recovery.domain.prepareNewItem': 'Preparar nova restauração · item',
  'family.recovery.domain.more': 'Mais restaurações salvas',
  'family.recovery.domain.exportHelp': 'A tentativa original salva continua disponível para exportação.',
  'family.recovery.domain.keep': 'Manter tentativa atual',
  'family.recovery.domain.refresh': 'Atualizar viagem',

  'family.recovery.title': 'Recuperação do trabalho salvo',
  'family.recovery.original': 'Trabalho original salvo',
  'family.recovery.check': 'Verificar salvamento original',
  'family.recovery.retry': 'Tentar salvamento original novamente',
  'family.recovery.retryCancel': 'Tentar cancelamento original novamente',
  'family.recovery.inspect': 'Inspecionar trabalho preservado',
  'family.recovery.notRetryable':
    'Este trabalho não pode ser tentado novamente aqui. Exporte-o ou abra as configurações Offline; nada foi removido.',
  'family.recovery.unknownSave':
    'O salvamento original ainda não foi resolvido e está preservado sem alterações. Tentar novamente envia o mesmo comando original.',
  'family.recovery.unknownCancel':
    'O cancelamento ainda não foi resolvido. O original permanece preservado; tentar novamente repete o mesmo cancelamento.',
  'family.recovery.actionFailed':
    'Não foi possível confirmar esta ação de recuperação. Inspecione ou exporte o original salvo antes de tentar novamente.',
  'family.recovery.proposed': 'A proposta foi salva para revisão. Carregando a viagem atual…',
  'family.recovery.rejected': 'A proposta foi rejeitada. Carregando a viagem atual…',
  'family.recovery.superseded': 'Esta tentativa de revisão não decidiu a proposta. Carregando seu estado atual…',
  'family.recovery.committed': 'O salvamento original foi confirmado. Carregando a viagem atual…',
  'family.recovery.cancelBooking':
    'O salvamento original da reserva foi cancelado e arquivado. Carregando a viagem atual…',
  'family.recovery.cancelPlanner':
    'O salvamento original do local ou visita foi cancelado e arquivado. Carregando a viagem atual…',
  'family.recovery.cancelRestore': 'A restauração original foi cancelada e arquivada. Carregando a viagem atual…',
  'family.recovery.cancelStay': 'A alteração original da hospedagem foi cancelada. Carregando a viagem atual…',
  'family.recovery.cancelPacking': 'A alteração salva da bagagem foi cancelada e arquivada. Carregando a viagem atual…',
  'family.recovery.draftCancelled':
    'O rascunho foi cancelado localmente. Seus recibos originais permanecem preservados.',
  'family.recovery.bookingDecision': 'Decisão sobre o salvamento original da reserva',
  'family.recovery.plannerDecision': 'Decisão sobre o salvamento original do local',
  'family.recovery.cancelBookingSave': 'Cancelar salvamento original da reserva…',
  'family.recovery.cancelPlannerSave': 'Cancelar salvamento original do planejador…',
  'family.recovery.bookingCancelHelp':
    'Cancelar este salvamento original da reserva? Se já foi salvo, continuará salvo. O original será preservado para exportação. Um salvamento corrigido deve ser iniciado separadamente após atualizar a viagem.',
  'family.recovery.plannerCancelHelp':
    'Cancelar este salvamento original do local ou visita? Se já foi salvo, continuará salvo. O original será preservado para exportação. Um salvamento corrigido deve ser iniciado separadamente após atualizar a viagem.',
  'family.recovery.confirmTitle': 'Confirmar cancelamento do salvamento original',
  'family.recovery.keep': 'Manter salvamento original',
  'family.recovery.confirm': 'Confirmar cancelamento',

  'common.save': 'Salvar',
  'common.showMore': 'Mostrar mais',
  'common.showLess': 'Mostrar menos',
  'common.cancel': 'Cancelar',
  'common.clear': 'Limpar',
  'common.delete': 'Excluir',
  'common.preview': 'Prévia',
  'common.edit': 'Editar',
  'common.add': 'Adicionar',
  'common.loading': 'Carregando...',
  'common.import': 'Importar',
  'common.select': 'Selecionar',
  'common.selectAll': 'Selecionar tudo',
  'common.deselectAll': 'Desmarcar tudo',
  'common.error': 'Erro',
  'common.unknownError': 'Erro desconhecido',
  'common.tooManyAttempts': 'Muitas tentativas. Tente novamente mais tarde.',
  'common.back': 'Voltar',
  'common.all': 'Todos',
  'common.close': 'Fechar',
  'common.open': 'Abrir',
  'common.upload': 'Enviar',
  'common.search': 'Buscar',
  'common.confirm': 'Confirmar',
  'common.ok': 'OK',
  'common.yes': 'Sim',
  'common.no': 'Não',
  'common.or': 'ou',
  'common.none': 'Nenhum',
  'common.date': 'Data',
  'common.rename': 'Renomear',
  'common.discardChanges': 'Descartar alterações',
  'common.discard': 'Descartar',
  'common.name': 'Nome',
  'common.email': 'E-mail',
  'common.password': 'Senha',
  'common.saving': 'Salvando...',
  'common.saved': 'Salvo',
  'common.expand': 'Expandir',
  'common.collapse': 'Recolher',
  'common.update': 'Atualizar',
  'common.change': 'Alterar',
  'common.uploading': 'Enviando…',
  'common.backToPlanning': 'Voltar ao planejamento',
  'common.reset': 'Redefinir',
  'common.copy': 'Copiar',
  'common.copied': 'Copiado',
  'common.justNow': 'agora mesmo',
  'common.hoursAgo': 'há {count}h',
  'common.daysAgo': 'há {count}d',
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
  'common.success': 'Sucesso',
};
export default common;
