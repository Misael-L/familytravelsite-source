import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': '지출 제안 검토',
  'family.recovery.domain.fx': '다른 통화의 지출',
  'family.recovery.domain.fxReview': '다른 통화의 지출 검토',
  'family.recovery.domain.receiptReview': '영수증 제안 검토',
  'family.recovery.domain.bundle': '영수증이 있는 지출',
  'family.recovery.domain.bundleReview': '영수증이 있는 지출 검토',
  'family.recovery.domain.nameSubject': '원래 요청 · {subject}',
  'family.recovery.domain.checkSubject': '원래 결과 확인: {subject}',
  'family.recovery.domain.retrySubject': '원래 요청 다시 시도: {subject}',
  'family.recovery.domain.retryCancelSubject': '원래 취소 다시 시도: {subject}',
  'family.recovery.domain.cancelSubject': '원래 요청 취소: {subject}…',
  'family.recovery.domain.decisionSubject': '원래 요청 결정: {subject}',
  'family.recovery.domain.confirmedSubject': '결과 확인됨: {subject}. 현재 여행 불러오는 중…',
  'family.recovery.domain.cancelledSubject': '원래 요청 취소됨: {subject}. 현재 여행 불러오는 중…',
  'family.recovery.domain.reviewCancelled':
    '검토 시도가 취소되었습니다. 제안은 계속 사용할 수 있습니다. 현재 여행 불러오는 중…',
  'family.recovery.domain.reviewApproved': '제안 검토 확인됨(승인): {subject}. 현재 여행 불러오는 중…',
  'family.recovery.domain.reviewRejected': '제안 검토 확인됨(거절): {subject}. 현재 여행 불러오는 중…',
  'family.recovery.domain.oldSession':
    '이 로그인에서는 원래 요청을 확인하거나 취소할 수 있습니다. 다시 제출하려면 원래 로그인과 활성화된 쓰기 권한이 필요합니다.',
  'family.recovery.domain.expenseReviewHelp':
    '이 검토가 이미 완료되었다면 결정은 그대로 유지됩니다. 그렇지 않으면 검토 시도만 취소되며 제안은 계속 사용할 수 있습니다.',
  'family.recovery.domain.expenseChangeHelp':
    '이 지출 변경을 취소하거나 대기 중인 제안을 철회할까요? 완료된 지출은 저장된 상태로 유지됩니다. 원본은 내보내기를 위해 보존됩니다.',
  'family.recovery.domain.reviewHelp':
    '검토 시도를 취소할까요? 완료된 결정은 유지되며 작성자의 제안은 독립적으로 남습니다.',
  'family.recovery.domain.fxChangeHelp':
    '이 외화 지출 변경을 취소하거나 대기 중인 제안을 철회할까요? 완료된 지출과 영수증은 저장된 상태로 유지됩니다.',
  'family.recovery.domain.bundleChangeHelp':
    '이 지출 및 영수증 변경을 취소하거나 대기 중인 제안을 철회할까요? 완료된 지출과 영수증은 저장된 상태로 유지됩니다.',
  'family.recovery.domain.receiptChangeHelp':
    '이 영수증 변경을 취소하거나 대기 중인 제안을 철회할까요? 완료된 첨부 파일은 저장된 상태로 유지됩니다.',
  'family.recovery.domain.paymentCancelHelp':
    '이 요청을 취소할까요? 완료된 결제, 제안 또는 결정은 저장된 상태로 유지됩니다. 저장된 제안을 철회하는 것은 별도 작업입니다.',
  'family.recovery.domain.paymentProposed': '검토용 제안 저장됨: {subject}. 현재 잔액이 새로 고쳐졌습니다.',
  'family.recovery.domain.paymentSuperseded': '이 요청은 제안을 결정하지 않았습니다. 현재 잔액이 새로 고쳐졌습니다.',
  'family.recovery.domain.paymentApproved': '제안 승인됨: {subject}. 현재 잔액이 새로 고쳐졌습니다.',
  'family.recovery.domain.paymentRejected': '제안 거절됨: {subject}. 현재 잔액이 새로 고쳐졌습니다.',
  'family.recovery.domain.paymentWithdrawn': '제안 철회됨: {subject}. 현재 잔액이 새로 고쳐졌습니다.',
  'family.recovery.domain.paymentCancelled': '원래 요청 취소됨: {subject}. 현재 잔액이 새로 고쳐졌습니다.',
  'family.recovery.domain.paymentConfirmed': '결과 확인됨: {subject}. 현재 잔액이 새로 고쳐졌습니다.',
  'family.recovery.domain.packingTitle': '짐 복원 결정',
  'family.recovery.domain.cancelBagQuestion': '이 저장된 가방 변경을 취소할까요?',
  'family.recovery.domain.cancelRestoreQuestion': '이 저장된 복원 시도를 취소할까요?',
  'family.recovery.domain.bagCancelled': '저장된 가방 변경이 취소되었습니다. 원본은 내보내기를 위해 보존됩니다.',
  'family.recovery.domain.restoreCancelled': '이 저장된 복원이 취소되었습니다. 원본은 내보내기를 위해 보존됩니다.',
  'family.recovery.domain.bagCommitted':
    '이전 가방 변경이 이미 반영되었습니다. 현재 상태를 보려면 여행을 새로 고치세요.',
  'family.recovery.domain.restoreCommitted':
    '이전 복원이 이미 반영되었습니다. 현재 상태를 보려면 여행을 새로 고치세요.',
  'family.recovery.domain.findParent': '상위 가방 찾기',
  'family.recovery.domain.noParent': '복원해야 할 삭제된 상위 가방이 없습니다. 저장된 시도는 변경되지 않습니다.',
  'family.recovery.domain.parentQuestion': '상위 가방 {name}을(를) 복원할까요?',
  'family.recovery.domain.parentRestore': '상위 가방 복원',
  'family.recovery.domain.childCommitted': '저장된 복원이 이미 반영되었습니다.',
  'family.recovery.domain.parentRestored': '상위 가방이 복원되었습니다. 남은 저장된 복원은 변경되지 않습니다.',
  'family.recovery.domain.parentUnknown': '상위 복원이 해결되지 않았습니다. 원래 시도를 유지하세요.',
  'family.recovery.domain.cancelBagRestore': '저장된 가방 복원 취소',
  'family.recovery.domain.cancelListRestore': '저장된 목록 복원 취소',
  'family.recovery.domain.cancelBagChange': '저장된 가방 변경 취소',
  'family.recovery.domain.cancelItemRestore': '저장된 항목 복원 취소',
  'family.recovery.domain.newQuestion': '현재 여행을 사용하여 새 복원을 시도할까요?',
  'family.recovery.domain.prepareNew': '새 복원 준비',
  'family.recovery.domain.prepareNewList': '새 복원 준비 · 목록',
  'family.recovery.domain.prepareNewBag': '새 복원 준비 · 가방',
  'family.recovery.domain.prepareNewItem': '새 복원 준비 · 항목',
  'family.recovery.domain.more': '더 많은 저장된 복원',
  'family.recovery.domain.exportHelp': '원래 저장된 시도는 계속 내보낼 수 있습니다.',
  'family.recovery.domain.keep': '현재 시도 유지',
  'family.recovery.domain.refresh': '여행 새로 고침',

  'family.recovery.title': '저장된 작업 복구',
  'family.recovery.original': '원래 저장된 작업',
  'family.recovery.check': '원래 저장 확인',
  'family.recovery.retry': '원래 저장 다시 시도',
  'family.recovery.retryCancel': '원래 취소 다시 시도',
  'family.recovery.inspect': '보존된 작업 살펴보기',
  'family.recovery.notRetryable':
    '여기서는 이 작업을 다시 시도할 수 없습니다. 내보내거나 오프라인 설정을 여세요. 삭제된 내용은 없습니다.',
  'family.recovery.unknownSave':
    '원래 저장은 아직 해결되지 않았으며 변경 없이 보존됩니다. 다시 시도하면 같은 원래 명령을 전송합니다.',
  'family.recovery.unknownCancel':
    '취소가 아직 해결되지 않았습니다. 원본은 보존되며 다시 시도하면 같은 취소를 반복합니다.',
  'family.recovery.actionFailed':
    '이 복구 작업을 확인할 수 없습니다. 다시 시도하기 전에 저장된 원본을 확인하거나 내보내세요.',
  'family.recovery.proposed': '제안이 검토용으로 저장되었습니다. 현재 여행 불러오는 중…',
  'family.recovery.rejected': '제안이 거절되었습니다. 현재 여행 불러오는 중…',
  'family.recovery.superseded': '이번 검토 시도는 제안을 결정하지 않았습니다. 현재 상태 불러오는 중…',
  'family.recovery.committed': '원래 저장이 확인되었습니다. 현재 여행 불러오는 중…',
  'family.recovery.cancelBooking': '원래 예약 저장이 취소되고 보관되었습니다. 현재 여행 불러오는 중…',
  'family.recovery.cancelPlanner': '원래 장소 또는 방문 저장이 취소되고 보관되었습니다. 현재 여행 불러오는 중…',
  'family.recovery.cancelRestore': '원래 복원이 취소되고 보관되었습니다. 현재 여행 불러오는 중…',
  'family.recovery.cancelStay': '원래 숙박 변경이 취소되었습니다. 현재 여행 불러오는 중…',
  'family.recovery.cancelPacking': '저장된 가방 변경이 취소되고 보관되었습니다. 현재 여행 불러오는 중…',
  'family.recovery.draftCancelled': '초안이 로컬에서 취소되었습니다. 원래 영수증은 보존됩니다.',
  'family.recovery.bookingDecision': '원래 예약 저장 결정',
  'family.recovery.plannerDecision': '원래 장소 저장 결정',
  'family.recovery.cancelBookingSave': '원래 예약 저장 취소…',
  'family.recovery.cancelPlannerSave': '원래 플래너 저장 취소…',
  'family.recovery.bookingCancelHelp':
    '이 원래 예약 저장을 취소할까요? 이미 저장되었다면 그대로 유지됩니다. 원본은 내보내기를 위해 보존됩니다. 수정된 저장은 여행을 새로 고친 후 별도로 시작해야 합니다.',
  'family.recovery.plannerCancelHelp':
    '이 원래 장소 또는 방문 저장을 취소할까요? 이미 저장되었다면 그대로 유지됩니다. 원본은 내보내기를 위해 보존됩니다. 수정된 저장은 여행을 새로 고친 후 별도로 시작해야 합니다.',
  'family.recovery.confirmTitle': '원래 저장 취소 확인',
  'family.recovery.keep': '원래 저장 유지',
  'family.recovery.confirm': '취소 확인',

  'common.save': '저장',
  'common.showMore': '더 보기',
  'common.showLess': '접기',
  'common.cancel': '취소',
  'common.clear': '지우기',
  'common.delete': '삭제',
  'common.preview': '미리보기',
  'common.edit': '편집',
  'common.add': '추가',
  'common.loading': '로딩 중...',
  'common.import': '가져오기',
  'common.select': '선택',
  'common.selectAll': '전체 선택',
  'common.deselectAll': '전체 해제',
  'common.error': '오류',
  'common.unknownError': '알 수 없는 오류',
  'common.tooManyAttempts': '시도 횟수가 너무 많습니다. 잠시 후 다시 시도해 주세요.',
  'common.back': '뒤로',
  'common.all': '전체',
  'common.close': '닫기',
  'common.open': '열기',
  'common.upload': '업로드',
  'common.search': '검색',
  'common.confirm': '확인',
  'common.ok': '확인',
  'common.yes': '예',
  'common.no': '아니오',
  'common.or': '또는',
  'common.none': '없음',
  'common.date': '날짜',
  'common.rename': '이름 변경',
  'common.discardChanges': '변경 사항 취소',
  'common.discard': '취소',
  'common.name': '이름',
  'common.email': '이메일',
  'common.password': '비밀번호',
  'common.saving': '저장 중...',
  'common.justNow': '방금 전',
  'common.hoursAgo': '{count}시간 전',
  'common.daysAgo': '{count}일 전',
  'common.saved': '저장됨',
  'common.update': '업데이트',
  'common.change': '변경',
  'common.uploading': '업로드 중…',
  'common.backToPlanning': '계획으로 돌아가기',
  'common.reset': '초기화',
  'common.expand': '펼치기',
  'common.collapse': '접기',
  'common.copy': '복사',
  'common.copied': '복사됨',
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
  'common.success': '성공',
};
export default common;
