/** 掛起整個 VisitForm 用的一筆填好的預約：場次與分頁暫存（VisitForm 的 VisitDraft）要對得上同一天、同一場。 */
export const validBooking = {
  slots: [{ id: 'slot-1', campus_key: 'yihua', slot_date: '2027-01-05', start_time: '10:00:00', end_time: '11:00:00', remaining: 1 }],
  draft: {
    campus: 'yihua', visitDate: '2027-01-05', slotId: 'slot-1',
    childName: '測試寶貝', childBirthdate: '2024-03-05', parentName: '測試家長', phone: '0912345678', email: '',
    expectedStart: '', referralSources: [], idempotencyKey: ''
  }
}
