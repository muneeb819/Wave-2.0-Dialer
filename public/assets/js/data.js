(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var STORAGE_KEY = "vicidial-practice-state-v3";

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function makeUsers() {
    var users = [];
    var add = function (from, to, group) {
      for (var n = from; n <= to; n += 1) {
        users.push({
          id: String(n),
          name: String(n),
          level: "1",
          group: group,
          active: "Y"
        });
      }
    };
    add(1001, 1030, "wavecloser");
    add(2014, 2030, "MVA_Verifiers");
    add(3030, 3030, "FE_Verifiers");
    add(5002, 5010, "wavecloser");
    return users;
  }

  function daysAgo(days, hour, minute) {
    var date = new Date();
    date.setDate(date.getDate() - days);
    date.setHours(hour, minute, 0, 0);
    return date.toISOString();
  }

  var seed = {
    users: makeUsers(),
    campaigns: [
      { id: "002", name: "wave MVA campaign", active: "Y", group: "---ALL---", dialMethod: "RATIO", level: "1", leadOrder: "RANDOM", dialStatus: "NEW-", dp: "1001-1002-5749" },
      { id: "1001", name: "FE Verifiers", active: "Y", group: "---ALL---", dialMethod: "RATIO", level: "1", leadOrder: "RANDOM", dialStatus: "NEW-", dp: "1001-1002-5749" },
      { id: "1002", name: "fe closers", active: "Y", group: "---ALL---", dialMethod: "RATIO", level: "1", leadOrder: "RANDOM", dialStatus: "NEW-", dp: "1001-1002-5749" },
      { id: "1010", name: "Mva_Vetting", active: "Y", group: "---ALL---", dialMethod: "RATIO", level: "1", leadOrder: "RANDOM", dialStatus: "NEW-", dp: "1001-1002-5749" },
      { id: "TESTCAMP", name: "Practice Test Campaign", active: "N", group: "---ALL---", dialMethod: "MANUAL", level: "1", leadOrder: "DOWN", dialStatus: "NEW-", dp: "1001-5749" }
    ],
    lists: [
      { id: "998", name: "Default Manual list", description: "Default Manual list", rtime: "X", leadsCount: 18, callTime: "campaign", active: "N", lastCall: "2026-11-17 13:14:40", campaign: "TESTCAMP" },
      { id: "999", name: "Default inbound list", description: "Default inbound list", rtime: "X", leadsCount: 11, callTime: "campaign", active: "N", lastCall: "2026-11-17 15:00:40", campaign: "TESTCAMP" },
      { id: "1000", name: "Web Leads - November", description: "Inbound web form leads", rtime: "Y", leadsCount: 8, callTime: "9am-6pm", active: "Y", lastCall: "2026-11-18 09:22:11", campaign: "1001" },
      { id: "1001", name: "MVA Opt-ins", description: "MVA verification opt-in list", rtime: "Y", leadsCount: 24, callTime: "campaign", active: "Y", lastCall: "2026-11-18 11:04:52", campaign: "1010" }
    ],
    leads: [
      { id: "L-10001", phone: "14155550101", first: "Ava", last: "Patel", list: "998", status: "NEW", lastCall: "2026-11-17 13:14:40", campaign: "TESTCAMP" },
      { id: "L-10002", phone: "14155550102", first: "Noah", last: "Williams", list: "998", status: "SALE", lastCall: "2026-11-17 14:02:18", campaign: "TESTCAMP" },
      { id: "L-10003", phone: "14155550103", first: "Mia", last: "Chen", list: "998", status: "CALLBK", lastCall: "2026-11-17 15:41:09", campaign: "TESTCAMP" },
      { id: "L-10004", phone: "14155550104", first: "Liam", last: "Brooks", list: "998", status: "NEW", lastCall: "", campaign: "TESTCAMP" },
      { id: "L-10005", phone: "14155550105", first: "Sofia", last: "Rossi", list: "999", status: "DROP", lastCall: "2026-11-17 15:00:40", campaign: "TESTCAMP" },
      { id: "L-10006", phone: "14155550106", first: "Ethan", last: "Hughes", list: "999", status: "NEW", lastCall: "", campaign: "TESTCAMP" },
      { id: "L-10007", phone: "14155550107", first: "Isla", last: "Morgan", list: "1000", status: "NEW", lastCall: "", campaign: "1001" },
      { id: "L-10008", phone: "14155550108", first: "Lucas", last: "Silva", list: "1000", status: "NA", lastCall: "2026-11-18 09:22:11", campaign: "1001" },
      { id: "L-10009", phone: "14155550109", first: "Amelia", last: "Ford", list: "1000", status: "NEW", lastCall: "", campaign: "1001" },
      { id: "L-10010", phone: "14155550110", first: "Oliver", last: "Reed", list: "1001", status: "SALE", lastCall: "2026-11-18 11:04:52", campaign: "1010" },
      { id: "L-10011", phone: "14155550111", first: "Harper", last: "Lopez", list: "1001", status: "NEW", lastCall: "", campaign: "1010" },
      { id: "L-10012", phone: "14155550112", first: "Elijah", last: "Turner", list: "1001", status: "CALLBK", lastCall: "2026-11-18 10:44:09", campaign: "1010" }
    ],
    dnc: [],
    scripts: [
      { id: "CALLNOTES", name: "Call Notes and Appointment Setting", active: "Y", group: "---ALL---", color: "#ffffff", text: "CALL NOTES\n\nGreet the contact and confirm their identity.\nRecord the outcome of the call and any follow-up date.\n\nAPPOINTMENT SETTING\n1. Confirm the best phone number.\n2. Offer two appointment times.\n3. Read back the confirmed date and time." },
      { id: "MVASCRIPT", name: "MVA Verification Script", active: "Y", group: "---ALL---", color: "#e6f0ff", text: "MVA VERIFICATION\n\nHi, this is the verification team. I am calling about your recent application.\nCan you confirm your full name and the best callback number?\n\nRecord the verified details before closing the call." }
    ],
    filters: [
      { id: "DROP72HOUR", name: "UK 72 hour Drop No Call", group: "---ALL---" },
      { id: "DNC_FED", name: "Federal DNC Match", group: "---ALL---" }
    ],
    groups: [
      { id: "ADMIN", name: "VICIDIAL ADMINISTRATORS", users: 6, active: 4, second: 0, force: "N" },
      { id: "FE_Verifiers", name: "FE_Verifiers", users: 30, active: 30, second: 0, force: "N" },
      { id: "IT_Department", name: "IT_Department", users: 1, active: 1, second: 0, force: "N" },
      { id: "Monitoring", name: "Monitoring", users: 4, active: 4, second: 0, force: "N" },
      { id: "MVA_Verifiers", name: "MVA_Verifiers", users: 30, active: 30, second: 0, force: "N" },
      { id: "MVA_Vetting", name: "MVA vetting", users: 1, active: 1, second: 0, force: "N" },
      { id: "wavecloser", name: "wavecloser", users: 9, active: 9, second: 0, force: "N" },
      { id: "wavefecloser", name: "wavefecloser", users: 31, active: 31, second: 0, force: "N" }
    ],
    remoteAgents: [],
    extensionGroups: [],
    inboundGroups: [
      { id: "FE_IN", name: "FE Inbound", active: "Y", color: "#e74c3c", nextAgent: "NEXT", queue: 0 },
      { id: "MVA_IN", name: "MVA Inbound", active: "Y", color: "#2f80c1", nextAgent: "NEXT", queue: 2 },
      { id: "AFTERHOURS", name: "After Hours", active: "N", color: "#7f8c8d", nextAgent: "NONE", queue: 0 }
    ],
    dids: [
      { id: "442081234567", description: "FE main line", active: "Y", group: "FE_IN", route: "GROUP" },
      { id: "442081234568", description: "MVA verification line", active: "Y", group: "MVA_IN", route: "GROUP" },
      { id: "442081234569", description: "Out of hours line", active: "N", group: "AFTERHOURS", route: "GROUP" }
    ],
    callMenus: [
      { id: "MAIN_MENU", name: "Main IVR Menu", active: "Y", options: 4 },
      { id: "AFTER_HRS", name: "After Hours Menu", active: "N", options: 3 }
    ],
    fpgGroups: [
      { id: "FPG_UK", name: "UK Filter Phone Group", numbers: 2 }
    ],
    servers: [
      { id: "wave1", description: "Server wave1", ip: "88.99.138.50", act: "Y/Y/Y", load: 19, cpu: "4%", chan: 61, agent: 14, disk: "18%", outbound: "LINK", inbound: "LINK" },
      { id: "wavedb", description: "Server wavedb", ip: "136.243.172.101", act: "Y/Y/Y", load: 63, cpu: "5%", chan: 48, agent: 11, disk: "19%", outbound: "LINK", inbound: "LINK" }
    ],
    admin: {
      callTimes: [
        { id: "24HRS", name: "24 Hours", start: "00:00", end: "23:59", active: "Y" },
        { id: "BIZ", name: "Business Hours", start: "09:00", end: "17:00", active: "Y" },
        { id: "EVE", name: "Evening Hours", start: "17:00", end: "23:00", active: "N" }
      ],
      shifts: [
        { id: "DAY", name: "Day Shift", start: "09:00", end: "18:00" },
        { id: "EVE", name: "Evening Shift", start: "14:00", end: "23:00" }
      ],
      phones: [
        { id: "1001", name: "Agent 1001 SIP", server: "wave1", status: "ACTIVE" },
        { id: "1002", name: "Agent 1002 SIP", server: "wave1", status: "ACTIVE" },
        { id: "2014", name: "Agent 2014 SIP", server: "wave1", status: "ACTIVE" }
      ],
      templates: [
        { id: "TPL_DEFAULT", name: "Default Agent Screen", type: "AGENT" },
        { id: "TPL_MVA", name: "MVA Verifier Screen", type: "AGENT" }
      ],
      carriers: [
        { id: "WAVE_UK", name: "Wave UK SIP", protocol: "SIP", active: "Y" },
        { id: "WAVE_US", name: "Wave US SIP", protocol: "SIP", active: "Y" }
      ],
      servers: [
        { id: "wave1", name: "Server wave1", ip: "88.99.138.50", active: "Y", load: "19%" },
        { id: "wavedb", name: "Server wavedb", ip: "136.243.172.101", active: "Y", load: "63%" }
      ],
      conferences: [
        { id: "8600", name: "Agent Conference Room", server: "wave1" },
        { id: "8601", name: "Verifier Conference", server: "wave1" }
      ],
      systemSettings: [
        { id: "company_name", name: "Company Name", value: "Wave Dialer" },
        { id: "default_server", name: "Default Server", value: "wave1" },
        { id: "admin_email", name: "Administrator Email", value: "admin@example.com" }
      ],
      screenLabels: [
        { id: "LABEL_AGENT", name: "Agent Screen Label Set", value: "Default Labels" },
        { id: "LABEL_ADMIN", name: "Admin Screen Label Set", value: "Administration" }
      ],
      screenColors: [
        { id: "COLOR_AGENT", name: "Agent Screen Palette", value: "ViciDial Blue" },
        { id: "COLOR_ADMIN", name: "Admin Screen Palette", value: "Classic Slate" }
      ],
      systemStatuses: [
        { id: "NEW", name: "New Lead", selectable: "Y" },
        { id: "INCALL", name: "In Call", selectable: "N" },
        { id: "SALE", name: "Sale", selectable: "Y" },
        { id: "DNC", name: "Do Not Call", selectable: "Y" }
      ],
      statusGroups: [
        { id: "SALE_GROUP", name: "Sales Outcomes", statuses: "SALE, XFER" },
        { id: "CONTACT_GROUP", name: "Contact Outcomes", statuses: "NEW, CALLBK, NA" }
      ],
      cidGroups: [
        { id: "CID_FE", name: "FE Numbers", numbers: "442081234567" },
        { id: "CID_MVA", name: "MVA Numbers", numbers: "442081234568" }
      ],
      voicemail: [
        { id: "1001", name: "Agent 1001 Voicemail", server: "wave1", active: "Y" },
        { id: "2014", name: "Agent 2014 Voicemail", server: "wave1", active: "Y" }
      ],
      audioStore: [
        { id: "AUD_001", name: "welcome_message.wav", date: "2026-11-10" },
        { id: "AUD_002", name: "hold_music_loop.wav", date: "2026-11-12" }
      ],
      musicOnHold: [
        { id: "MOH_DEFAULT", name: "Default Music On Hold", active: "Y" },
        { id: "MOH_SALES", name: "Sales Music On Hold", active: "N" }
      ],
      vmMessageGroups: [
        { id: "VMG_MAIN", name: "Main Voicemail Messages", messages: 3 },
        { id: "VMG_SALES", name: "Sales Voicemail Messages", messages: 2 }
      ],
      settingsContainers: [
        { id: "SC_AGENT", name: "Agent Settings Container", entries: 8 },
        { id: "SC_CAMPAIGN", name: "Campaign Settings Container", entries: 5 }
      ],
      ipLists: [
        { id: "IP_OFFICE", name: "Office IP List", entries: 2 },
        { id: "IP_VENDOR", name: "Vendor IP List", entries: 4 }
      ],
      queueGroups: [
        { id: "QG_FE", name: "FE Queue Group", active: "Y" },
        { id: "QG_MVA", name: "MVA Queue Group", active: "Y" }
      ]
    },
    campaignConfig: {
      statuses: [
        { id: "NEW", name: "New Lead", selectable: "Y", hotkey: "N", humanAnswer: "N", callback: "Y" },
        { id: "INCALL", name: "In Call", selectable: "N", hotkey: "N", humanAnswer: "N", callback: "N" },
        { id: "SALE", name: "Sale", selectable: "Y", hotkey: "S", humanAnswer: "Y", callback: "N" },
        { id: "CALLBK", name: "Callback", selectable: "Y", hotkey: "C", humanAnswer: "Y", callback: "Y" },
        { id: "DROP", name: "Dropped Call", selectable: "N", hotkey: "N", humanAnswer: "N", callback: "N" }
      ],
      hotkeys: [
        { id: "HK_PAUSE", name: "Pause / Resume", status: "PAUSE" },
        { id: "HK_SALE", name: "Disposition as SALE", status: "SALE" },
        { id: "HK_CALLBK", name: "Disposition as CALLBK", status: "CALLBK" }
      ],
      leadRecycle: [
        { id: "RECYCLE_1", name: "Attempt 1", delay: "15", active: "Y" },
        { id: "RECYCLE_2", name: "Attempt 2", delay: "1440", active: "Y" }
      ],
      autoAltDial: [
        { id: "NEW", name: "New leads", status: "AUTO" },
        { id: "CALLBK", name: "Callbacks", status: "MANUAL" }
      ],
      listMix: [
        { id: "MIX_1", campaign: "TESTCAMP", list: "998", ratio: "1" },
        { id: "MIX_2", campaign: "1001", list: "1000", ratio: "1" }
      ],
      pauseCodes: [
        { id: "BRK", name: "Break", billable: "N" },
        { id: "LUNCH", name: "Lunch", billable: "N" }
      ],
      presets: [
        { id: "STANDARD", name: "Standard Ratio", dialMethod: "RATIO", level: "1" },
        { id: "AGGRESSIVE", name: "Aggressive", dialMethod: "RATIO", level: "3" }
      ],
      acCid: [
        { id: "AC_1", campaign: "TESTCAMP", name: "Practice Caller ID", active: "Y" },
        { id: "AC_2", campaign: "1001", name: "FE Caller ID", active: "Y" }
      ]
    },
    punches: [
      { id: "P-1", user: "1001", in: daysAgo(1, 9, 2), out: daysAgo(1, 17, 6) },
      { id: "P-2", user: "1002", in: daysAgo(1, 8, 55), out: daysAgo(1, 16, 40) }
    ]
  };

  function loadState() {
    var state = clone(seed);
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return state;
      var saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return state;
      Object.keys(state).forEach(function (key) {
        if (saved[key] !== undefined) state[key] = saved[key];
      });
      if (saved.admin) {
        Object.keys(state.admin).forEach(function (key) {
          if (!Array.isArray(saved.admin[key])) state.admin[key] = clone(seed.admin[key]);
        });
      }
      if (saved.campaignConfig) {
        Object.keys(state.campaignConfig).forEach(function (key) {
          if (!Array.isArray(saved.campaignConfig[key])) state.campaignConfig[key] = clone(seed.campaignConfig[key]);
        });
      }
    } catch (error) {
      /* Storage can be unavailable on file:// in some browsers. */
    }
    return state;
  }

  var state = loadState();

  function save() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      /* Keep working in memory if storage is blocked. */
    }
  }

  function reset() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      /* Ignore storage errors. */
    }
  }

  function nextNumericId(rows, start) {
    var highest = start || 1000;
    rows.forEach(function (row) {
      var n = parseInt(row.id, 10);
      if (!isNaN(n) && n > highest) highest = n;
    });
    return String(highest + 1);
  }

  VI.data = {
    state: state,
    save: save,
    reset: reset,
    seed: seed,
    nextNumericId: nextNumericId,
    clone: clone
  };
})();
