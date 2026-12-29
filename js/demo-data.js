import { addDays, mondayOf } from './core.js';

// A fictional cabling contractor. Weeks are built backwards from today, so the demo never looks stale.
export function demoState(today) {
  const users = [
    { id: 'u0', name: 'Dana Whitlock', role: 'manager', active: true, rate: 0, overtimeRate: 0 },
    { id: 'u1', name: 'Marcus Bell', role: 'engineer', active: true, rate: 3800, overtimeRate: 5700 },
    { id: 'u2', name: 'Priya Nand', role: 'engineer', active: true, rate: 4200, overtimeRate: 6300 },
    { id: 'u3', name: 'Tom Okafor', role: 'engineer', active: true, rate: 3400, overtimeRate: 5100 },
    { id: 'u4', name: 'Elena Ruiz', role: 'engineer', active: true, rate: 3950, overtimeRate: 5925 },
  ];
  const projects = [
    { id: 'p1', name: 'Riverside Clinic, floor 2', client: 'Riverside Clinic', color: 'blue', active: true },
    { id: 'p2', name: 'Oak Street School CCTV', client: 'Oak Street School', color: 'yellow', active: true },
    { id: 'p3', name: 'Harbor Warehouse fiber', client: 'Harbor Storage', color: 'orange', active: true },
    { id: 'p4', name: 'Maple Offices Wi-Fi', client: 'Maple Offices', color: 'green', active: true },
    { id: 'p5', name: 'Bakery on Fifth', client: 'Bakery on Fifth', color: 'purple', active: false },
  ];
  // [day, project, hours, overtime, note]
  const plans = {
    u1: [[0, 'p1', 8, 0, 'Pulled Cat6A to rooms 201 to 208'], [1, 'p1', 8, 1.5, 'Stayed late to finish the riser'], [2, 'p1', 4, 0, 'Terminated patch panel A'], [2, 'p4', 4, 0, 'Site survey for access points'], [3, 'p4', 8, 0, 'Mounted 6 access points'], [4, 'p4', 7.5, 0, 'Tested coverage, 2 dead spots left']],
    u2: [[0, 'p3', 8, 0, 'Fiber splice, trays 1 and 2'], [1, 'p3', 8, 2, 'Waited on lift, spliced after 4 pm'], [2, 'p3', 8, 0, 'OTDR tests'], [3, 'p3', 8, 0, 'Labels and test report'], [4, 'p2', 6, 0, 'Camera positions with the school']],
    u3: [[0, 'p2', 8, 0, 'Conduit in the east hall'], [1, 'p2', 8, 0, ''], [2, 'p2', 8, 0, 'Mounted cameras 1 to 5'], [3, 'p2', 8, 3, 'Night access only after class'], [4, 'p2', 5, 0, 'Recorder set up']],
    u4: [[0, 'p4', 8, 0, 'Switch rack in comms room'], [1, 'p1', 8, 0, 'Helped Marcus on floor 2'], [2, 'p1', 8, 0, ''], [3, 'p3', 8, 1, 'Second splice tray'], [4, 'p3', 8, 0, 'Clean up and photos']],
  };
  const thisWeek = mondayOf(today);
  const dayIndex = Math.round((Date.parse(today) - Date.parse(thisWeek)) / 86400000);
  const sheets = []; let n = 0;
  const at = (iso, time) => `${iso}T${time}`;
  for (const back of [4, 3, 2, 1, 0]) {
    const week = addDays(thisWeek, -7 * back);
    for (const user of users.filter((u) => u.role === 'engineer')) {
      const plan = plans[user.id]
        .filter(([day]) => back > 0 || day < dayIndex)
        .map(([day, projectId, hours, overtime, note], i) => {
          const old = back >= 3 && projectId === 'p2';
          return { id: `e${(n += 1)}`, date: addDays(week, day), projectId: old ? 'p5' : projectId, hours, overtime: (back + i) % 3 === 1 ? 0 : overtime, note: back > 1 ? '' : note };
        });
      const sheet = { id: `s${(n += 1)}`, userId: user.id, week, status: 'draft', entries: plan, approvedRates: null, returnReason: null, paidOn: null, history: [] };
      if (back > 0) {
        sheet.status = 'submitted';
        sheet.history.push({ by: user.name, action: 'Submitted', at: at(addDays(week, 4), '17:12') });
      }
      if (back > 1) {
        sheet.status = 'approved'; sheet.approvedRates = { rate: user.rate, overtimeRate: user.overtimeRate };
        sheet.history.push({ by: 'Dana Whitlock', action: 'Approved', at: at(addDays(week, 7), '09:05') });
      }
      if (back > 2) {
        sheet.paidOn = addDays(week, 9);
        sheet.history.push({ by: 'Dana Whitlock', action: 'Marked as paid', at: at(addDays(week, 9), '11:30') });
      }
      if (back === 1 && user.id === 'u4') {
        sheet.status = 'returned'; sheet.returnReason = 'Tuesday and Wednesday look swapped with Marcus. Please check the project.';
        sheet.history.push({ by: 'Dana Whitlock', action: 'Sent back', at: at(addDays(week, 7), '09:20'), note: sheet.returnReason });
      }
      sheets.push(sheet);
    }
  }
  return { users, projects, sheets };
}
