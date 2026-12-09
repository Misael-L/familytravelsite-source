import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': '支出提案のレビュー',
  'family.recovery.domain.fx': '別の通貨の支出',
  'family.recovery.domain.fxReview': '別の通貨の支出のレビュー',
  'family.recovery.domain.receiptReview': '領収書提案のレビュー',
  'family.recovery.domain.bundle': '領収書付きの支出',
  'family.recovery.domain.bundleReview': '領収書付き支出のレビュー',
  'family.recovery.domain.nameSubject': '元のリクエスト · {subject}',
  'family.recovery.domain.checkSubject': '元の結果を確認：{subject}',
  'family.recovery.domain.retrySubject': '元のリクエストを再試行：{subject}',
  'family.recovery.domain.retryCancelSubject': '元のキャンセルを再試行：{subject}',
  'family.recovery.domain.cancelSubject': '元のリクエストをキャンセル：{subject}…',
  'family.recovery.domain.decisionSubject': '元のリクエストの判断：{subject}',
  'family.recovery.domain.confirmedSubject': '結果を確認しました：{subject}。現在の旅行を読み込み中…',
  'family.recovery.domain.cancelledSubject': '元のリクエストをキャンセルしました：{subject}。現在の旅行を読み込み中…',
  'family.recovery.domain.reviewCancelled':
    'レビューの試行をキャンセルしました。提案は引き続き利用できます。現在の旅行を読み込み中…',
  'family.recovery.domain.reviewApproved': '提案のレビューを確認しました（承認）：{subject}。現在の旅行を読み込み中…',
  'family.recovery.domain.reviewRejected': '提案のレビューを確認しました（却下）：{subject}。現在の旅行を読み込み中…',
  'family.recovery.domain.oldSession':
    'このログインでは元のリクエストの確認またはキャンセルができます。再送信には元のログインと有効な書き込み権限が必要です。',
  'family.recovery.domain.expenseReviewHelp':
    'このレビューが完了済みの場合、判断はそのまま維持されます。それ以外はレビューの試行だけをキャンセルし、提案は引き続き利用できます。',
  'family.recovery.domain.expenseChangeHelp':
    'この支出の変更をキャンセルするか保留中の提案を取り下げますか？完了済みの支出は保存されたままです。元の内容はエクスポート用に保持されます。',
  'family.recovery.domain.reviewHelp':
    'レビューの試行をキャンセルしますか？完了済みの判断は維持され、作成者の提案は独立したままです。',
  'family.recovery.domain.fxChangeHelp':
    'この外貨支出の変更をキャンセルするか保留中の提案を取り下げますか？完了済みの支出と領収書は保存されたままです。',
  'family.recovery.domain.bundleChangeHelp':
    'この支出と領収書の変更をキャンセルするか保留中の提案を取り下げますか？完了済みの支出と領収書は保存されたままです。',
  'family.recovery.domain.receiptChangeHelp':
    'この領収書の変更をキャンセルするか保留中の提案を取り下げますか？完了済みの添付ファイルは保存されたままです。',
  'family.recovery.domain.paymentCancelHelp':
    'このリクエストをキャンセルしますか？完了済みの支払い、提案、判断は保存されたままです。保存済みの提案の取り下げは別の操作です。',
  'family.recovery.domain.paymentProposed': '提案をレビュー用に保存しました：{subject}。現在の残高を更新しました。',
  'family.recovery.domain.paymentSuperseded':
    'このリクエストでは提案の判断は確定しませんでした。現在の残高を更新しました。',
  'family.recovery.domain.paymentApproved': '提案を承認しました：{subject}。現在の残高を更新しました。',
  'family.recovery.domain.paymentRejected': '提案を却下しました：{subject}。現在の残高を更新しました。',
  'family.recovery.domain.paymentWithdrawn': '提案を取り下げました：{subject}。現在の残高を更新しました。',
  'family.recovery.domain.paymentCancelled':
    '元のリクエストをキャンセルしました：{subject}。現在の残高を更新しました。',
  'family.recovery.domain.paymentConfirmed': '結果を確認しました：{subject}。現在の残高を更新しました。',
  'family.recovery.domain.packingTitle': 'パッキングの復元判断',
  'family.recovery.domain.cancelBagQuestion': 'この保存済みのバッグ変更をキャンセルしますか？',
  'family.recovery.domain.cancelRestoreQuestion': 'この保存済みの復元試行をキャンセルしますか？',
  'family.recovery.domain.bagCancelled':
    '保存済みのバッグ変更をキャンセルしました。元の内容はエクスポート用に保持されます。',
  'family.recovery.domain.restoreCancelled':
    'この保存済みの復元をキャンセルしました。元の内容はエクスポート用に保持されます。',
  'family.recovery.domain.bagCommitted':
    '以前のバッグ変更はすでに確定しています。旅行を再読み込みして現在の状態を確認してください。',
  'family.recovery.domain.restoreCommitted':
    '以前の復元はすでに確定しています。旅行を再読み込みして現在の状態を確認してください。',
  'family.recovery.domain.findParent': '親バッグを探す',
  'family.recovery.domain.noParent': '復元が必要な削除済みの親バッグはありません。保存済みの試行は変更されません。',
  'family.recovery.domain.parentQuestion': '親バッグ {name} を復元しますか？',
  'family.recovery.domain.parentRestore': '親バッグを復元',
  'family.recovery.domain.childCommitted': '保存済みの復元はすでに確定しています。',
  'family.recovery.domain.parentRestored': '親バッグを復元しました。残りの保存済み復元は変更されません。',
  'family.recovery.domain.parentUnknown': '親バッグの復元は未解決です。元の試行を保持してください。',
  'family.recovery.domain.cancelBagRestore': '保存済みのバッグ復元をキャンセル',
  'family.recovery.domain.cancelListRestore': '保存済みのリスト復元をキャンセル',
  'family.recovery.domain.cancelBagChange': '保存済みのバッグ変更をキャンセル',
  'family.recovery.domain.cancelItemRestore': '保存済みのアイテム復元をキャンセル',
  'family.recovery.domain.newQuestion': '現在の旅行で新しい復元を試しますか？',
  'family.recovery.domain.prepareNew': '新しい復元を準備',
  'family.recovery.domain.prepareNewList': '新しい復元を準備 · リスト',
  'family.recovery.domain.prepareNewBag': '新しい復元を準備 · バッグ',
  'family.recovery.domain.prepareNewItem': '新しい復元を準備 · アイテム',
  'family.recovery.domain.more': 'その他の保存済み復元',
  'family.recovery.domain.exportHelp': '元の保存済み試行は引き続きエクスポートできます。',
  'family.recovery.domain.keep': '現在の試行を保持',
  'family.recovery.domain.refresh': '旅行を再読み込み',

  'family.recovery.title': '保存した作業の復旧',
  'family.recovery.original': '元の保存済み作業',
  'family.recovery.check': '元の保存を確認',
  'family.recovery.retry': '元の保存を再試行',
  'family.recovery.retryCancel': '元のキャンセルを再試行',
  'family.recovery.inspect': '保持された作業を確認',
  'family.recovery.notRetryable':
    'この作業はここでは再試行できません。エクスポートするかオフライン設定を開いてください。削除されたものはありません。',
  'family.recovery.unknownSave':
    '元の保存は未解決のまま変更せず保持されています。再試行すると同じ元のコマンドが送信されます。',
  'family.recovery.unknownCancel':
    'キャンセルは未解決です。元の内容は保持されており、再試行すると同じキャンセルが繰り返されます。',
  'family.recovery.actionFailed':
    'この復旧操作を確認できませんでした。再試行する前に、保存された元の内容を確認またはエクスポートしてください。',
  'family.recovery.proposed': '提案をレビュー用に保存しました。現在の旅行を読み込み中…',
  'family.recovery.rejected': '提案は却下されました。現在の旅行を読み込み中…',
  'family.recovery.superseded': '今回のレビューでは提案の判断は確定しませんでした。現在の状態を読み込み中…',
  'family.recovery.committed': '元の保存を確認しました。現在の旅行を読み込み中…',
  'family.recovery.cancelBooking': '元の予約保存をキャンセルし、アーカイブしました。現在の旅行を読み込み中…',
  'family.recovery.cancelPlanner':
    '元の場所または訪問の保存をキャンセルし、アーカイブしました。現在の旅行を読み込み中…',
  'family.recovery.cancelRestore': '元の復元をキャンセルし、アーカイブしました。現在の旅行を読み込み中…',
  'family.recovery.cancelStay': '元の宿泊の変更をキャンセルしました。現在の旅行を読み込み中…',
  'family.recovery.cancelPacking': '保存されたバッグの変更をキャンセルし、アーカイブしました。現在の旅行を読み込み中…',
  'family.recovery.draftCancelled': '下書きをローカルでキャンセルしました。元の領収書は保持されています。',
  'family.recovery.bookingDecision': '元の予約保存の判断',
  'family.recovery.plannerDecision': '元の場所保存の判断',
  'family.recovery.cancelBookingSave': '元の予約保存をキャンセル…',
  'family.recovery.cancelPlannerSave': '元のプランナー保存をキャンセル…',
  'family.recovery.bookingCancelHelp':
    'この元の予約保存をキャンセルしますか？すでに保存済みの場合は、そのまま保持されます。元の内容はエクスポート用に保持されます。修正した保存は、旅行の再読み込み後に別途開始してください。',
  'family.recovery.plannerCancelHelp':
    'この元の場所または訪問の保存をキャンセルしますか？すでに保存済みの場合は、そのまま保持されます。元の内容はエクスポート用に保持されます。修正した保存は、旅行の再読み込み後に別途開始してください。',
  'family.recovery.confirmTitle': '元の保存のキャンセルを確認',
  'family.recovery.keep': '元の保存を保持',
  'family.recovery.confirm': 'キャンセルを確認',

  'common.save': '保存',
  'common.showMore': 'もっと見る',
  'common.showLess': '閉じる',
  'common.cancel': 'キャンセル',
  'common.clear': 'クリア',
  'common.delete': '削除',
  'common.preview': 'プレビュー',
  'common.edit': '編集',
  'common.add': '追加',
  'common.loading': '読み込み中…',
  'common.import': 'インポート',
  'common.select': '選択',
  'common.selectAll': 'すべて選択',
  'common.deselectAll': 'すべて解除',
  'common.error': 'エラー',
  'common.unknownError': '不明なエラー',
  'common.tooManyAttempts': '試行回数が多すぎます。時間をおいて再度お試しください。',
  'common.back': '戻る',
  'common.all': 'すべて',
  'common.close': '閉じる',
  'common.open': '開く',
  'common.upload': 'アップロード',
  'common.search': '検索',
  'common.confirm': '確認',
  'common.ok': 'OK',
  'common.yes': 'はい',
  'common.no': 'いいえ',
  'common.or': 'または',
  'common.none': 'なし',
  'common.date': '日付',
  'common.rename': '名前を変更',
  'common.discardChanges': '変更をキャンセル',
  'common.discard': 'キャンセル',
  'common.name': '名前',
  'common.email': 'メールアドレス',
  'common.password': 'パスワード',
  'common.saving': '保存中…',
  'common.justNow': 'たった今',
  'common.hoursAgo': '{count}時間前',
  'common.daysAgo': '{count}日前',
  'common.saved': '保存しました',
  'common.update': '更新',
  'common.change': '変更',
  'common.uploading': 'アップロード中…',
  'common.backToPlanning': 'プランに戻る',
  'common.reset': 'リセット',
  'common.expand': '展開',
  'common.collapse': '折りたたむ',
  'common.copy': 'コピー',
  'common.copied': 'コピーしました',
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
  'common.success': '成功',
};
export default common;
