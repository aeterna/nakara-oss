import ticketsDict from './i18n/tickets.js';
import panelsDict from './i18n/panels.js';
import analyticsDict from './i18n/analytics.js';
import tagsDict from './i18n/tags.js';
import serversDict from './i18n/servers.js';
import privacyDict from './i18n/privacy.js';

export type Locale = 'th' | 'en';

export const baseTranslations = {
  th: {
    appTitle: 'ระบบตั๋ว Nakara',
    loginWithDiscord: 'เข้าสู่ระบบด้วย Discord',
    loginDesc: 'เข้าสู่ระบบเพื่อจัดการระบบตั๋วของเซิร์ฟเวอร์ Discord ที่คุณดูแล',
    logout: 'ออกจากระบบ',
    switchGuild: 'เปลี่ยนเซิร์ฟเวอร์',
    categories: 'หมวดหมู่',
    settings: 'ตั้งค่า',
    guildPickerTitle: 'เลือกเซิร์ฟเวอร์',
    guildPickerDesc: 'เลือกเซิร์ฟเวอร์ Discord ที่คุณต้องการจัดการระบบตั๋ว',
    manage: 'จัดการ',
    noPermission: 'ไม่มีสิทธิ์จัดการ',
    categoriesTitle: 'หมวดหมู่ตั๋ว',
    categoriesDesc: 'จัดการหมวดหมู่ตั๋วสำหรับเซิร์ฟเวอร์นี้',
    createCategory: 'สร้างหมวดหมู่',
    editCategory: 'แก้ไขหมวดหมู่',
    deleteCategory: 'ลบ',
    edit: 'แก้ไข',
    categoryName: 'ชื่อหมวดหมู่ (Category Name)',
    emoji: 'อิโมจิ (Emoji)',
    mode: 'โหมด (Mode)',
    modeThread: 'เธรด (Thread)',
    modeChannel: 'ช่องข้อความ (Channel)',
    parentChannelId: 'ช่องหลัก (Parent Channel)',
    staffRoleIds: 'บทบาททีมงาน (Staff Roles)',
    nameTemplate: 'รูปแบบชื่อตั๋ว (Name Template)',
    welcomeMessage: 'ข้อความต้อนรับ (Welcome Message)',
    maxOpenTickets: 'จำนวนตั๋วสูงสุดที่เปิดได้ต่อคน (Max Open Tickets)',
    autoCloseHours: 'ปิดอัตโนมัติ (Auto Close Hours)',
    gameServer: 'เซิร์ฟเวอร์เกม',
    none: 'ไม่มี',
    saveCategory: 'บันทึกหมวดหมู่ (Save Category)',
    cancel: 'ยกเลิก',
    confirmDelete: 'คุณแน่ใจหรือไม่ว่าต้องการลบหมวดหมู่นี้?',
    loading: 'กำลังโหลด...',
    noCategories: 'ไม่พบหมวดหมู่',
    noGuilds: 'ไม่พบเซิร์ฟเวอร์ที่คุณจัดการได้ · ต้องเป็นเจ้าของเซิร์ฟ มีสิทธิ์ Manage Server หรือมี role staff ของหมวดตั๋ว',
    settingsTitle: 'ตั้งค่าเซิร์ฟเวอร์',
    settingsDesc: 'ตั้งค่าระบบตั๋วทั่วไปสำหรับเซิร์ฟเวอร์นี้',
    locale: 'ภาษาเริ่มต้น (Locale)',
    retentionDays: 'ระยะเวลาเก็บข้อมูลตั๋ว (Retention Days)',
    logChannelId: 'ID ช่องบันทึกประวัติ (Log Channel ID)',
    ratingDm: 'ส่งแบบประเมินความพึงพอใจทางข้อความส่วนตัว (Rating DM)',
    privacyPolicyUrl: 'ลิงก์นโยบายความเป็นส่วนตัว (Privacy Policy URL)',
    saveSettings: 'บันทึกการตั้งค่า (Save Settings)',
    settingsSaved: 'บันทึกการตั้งค่าเรียบร้อยแล้ว',
    error: 'เกิดข้อผิดพลาด',
    selectChannel: 'เลือกช่อง...',
    discordLookupFailed: 'ไม่สามารถโหลดข้อมูลจาก Discord ได้',
    switchToEnglish: 'EN',
    switchToThai: 'TH',
    // Gate keys (lane G) — add gate.* keys only inside this section.
    // Pulse keys (lane J) — add pulse.* keys only inside this section.
    // SLA keys (lane K) — add sla.* keys only inside this section.
  },
  en: {
    appTitle: 'Nakara Tickets',
    loginWithDiscord: 'Login with Discord',
    loginDesc: 'Log in to manage ticket settings for Discord servers you manage',
    logout: 'Logout',
    switchGuild: 'Switch Server',
    categories: 'Categories',
    settings: 'Settings',
    guildPickerTitle: 'Select Server',
    guildPickerDesc: 'Select a Discord server to manage ticket settings',
    manage: 'Manage',
    noPermission: 'No Permission',
    categoriesTitle: 'Ticket Categories',
    categoriesDesc: 'Manage ticket categories for this server',
    createCategory: 'Create Category',
    editCategory: 'Edit Category',
    deleteCategory: 'Delete',
    edit: 'Edit',
    categoryName: 'Category Name',
    emoji: 'Emoji',
    mode: 'Mode',
    modeThread: 'Thread',
    modeChannel: 'Channel',
    parentChannelId: 'Parent Channel',
    staffRoleIds: 'Staff Roles',
    nameTemplate: 'Name Template',
    welcomeMessage: 'Welcome Message',
    maxOpenTickets: 'Max Open Tickets',
    autoCloseHours: 'Auto Close Hours',
    gameServer: 'Game server',
    none: 'None',
    saveCategory: 'Save Category',
    cancel: 'Cancel',
    confirmDelete: 'Are you sure you want to delete this category?',
    loading: 'Loading...',
    noCategories: 'No categories found',
    noGuilds: 'No servers you can manage. You need to own the server, have Manage Server, or hold a ticket category staff role.',
    settingsTitle: 'Guild Settings',
    settingsDesc: 'Configure general ticket settings for this server',
    locale: 'Locale',
    retentionDays: 'Retention Days',
    logChannelId: 'Log Channel ID',
    ratingDm: 'Send Rating DM',
    privacyPolicyUrl: 'Privacy Policy URL',
    saveSettings: 'Save Settings',
    settingsSaved: 'Settings saved successfully',
    error: 'An error occurred',
    selectChannel: 'Select channel...',
    discordLookupFailed: 'Failed to load Discord data',
    switchToEnglish: 'EN',
    switchToThai: 'TH',
    // Gate keys (lane G) — add gate.* keys only inside this section.
    // Pulse keys (lane J) — add pulse.* keys only inside this section.
    // SLA keys (lane K) — add sla.* keys only inside this section.
  },
} as const;

export const translations: Record<Locale, Record<string, string>> = {
  th: {
    ...baseTranslations.th,
    ...(ticketsDict.th as Record<string, string>),
    ...(panelsDict.th as Record<string, string>),
    ...(analyticsDict.th as Record<string, string>),
    ...(tagsDict.th as Record<string, string>),
    ...(serversDict.th as Record<string, string>),
    ...(privacyDict.th as Record<string, string>),
  },
  en: {
    ...baseTranslations.en,
    ...(ticketsDict.en as Record<string, string>),
    ...(panelsDict.en as Record<string, string>),
    ...(analyticsDict.en as Record<string, string>),
    ...(tagsDict.en as Record<string, string>),
    ...(serversDict.en as Record<string, string>),
    ...(privacyDict.en as Record<string, string>),
  },
};

export type TranslationKey = keyof typeof baseTranslations.en | (string & {});

export function t(key: TranslationKey, locale: Locale = 'th'): string {
  const dict = translations[locale] || translations.th;
  return dict[key] ?? translations.en[key] ?? key;
}
