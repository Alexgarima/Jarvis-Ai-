import { permissionManager } from './PermissionManager';

export interface Contact {
  id: string;
  name: string;
  phoneNumber: string;
  relation?: string;
  avatarColor?: string;
  isConfigured?: boolean;
}

const DEFAULT_CONTACTS: Contact[] = [
  { id: 'c1', name: 'Papa', phoneNumber: '', relation: 'Father', avatarColor: '#06b6d4', isConfigured: false },
  { id: 'c2', name: 'Mummy', phoneNumber: '', relation: 'Mother', avatarColor: '#ec4899', isConfigured: false },
  { id: 'c3', name: 'Emergency', phoneNumber: '112', relation: 'Police / SOS', avatarColor: '#ef4444', isConfigured: true },
];

const STORAGE_KEY = 'jarvis_contacts_v1';
const DUMMY_MOCK_NUMBERS = new Set([
  '+919876543210',
  '9876543210',
  '+919876543211',
  '9876543211',
  '+919876543212',
  '9876543212',
  '+919887290000',
  '9887290000',
]);

class CallManager {
  private contacts: Contact[] = [];

  constructor() {
    this.loadContacts();
  }

  private loadContacts() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.contacts = parsed
            .filter((c) => c && typeof c === 'object')
            .map((c, idx) => {
              const rawNum = typeof c.phoneNumber === 'string' ? c.phoneNumber.trim() : '';
              const isDummy = DUMMY_MOCK_NUMBERS.has(rawNum.replace(/[\s\-]/g, ''));
              return {
                id: typeof c.id === 'string' && c.id ? c.id : `c_${idx}`,
                name: typeof c.name === 'string' && c.name.trim() ? c.name.trim() : 'Contact',
                phoneNumber: isDummy ? '' : rawNum,
                relation: typeof c.relation === 'string' ? c.relation : undefined,
                avatarColor: typeof c.avatarColor === 'string' ? c.avatarColor : '#06b6d4',
                isConfigured: !isDummy && Boolean(rawNum),
              };
            });
          this.saveContacts();
          return;
        }
      }
      this.contacts = [...DEFAULT_CONTACTS];
      this.saveContacts();
    } catch {
      this.contacts = [...DEFAULT_CONTACTS];
    }
  }

  public updateContactNumberByName(name: string, phoneNumber: string): boolean {
    const cleanNum = phoneNumber.trim();
    if (!cleanNum) return false;
    const target = this.findContact(name);
    if (target) {
      target.phoneNumber = cleanNum;
      target.isConfigured = true;
      this.saveContacts();
      return true;
    } else {
      this.addContact({
        name: name.trim(),
        phoneNumber: cleanNum,
        relation: 'Contact',
        isConfigured: true,
      });
      return true;
    }
  }

  public removeContactNumberByName(name: string): boolean {
    const target = this.findContact(name);
    if (target) {
      target.phoneNumber = '';
      target.isConfigured = false;
      this.saveContacts();
      return true;
    }
    return false;
  }

  public getContacts(): Contact[] {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (
        w.JarvisAndroid &&
        typeof w.JarvisAndroid.hasContactsPermission === 'function' &&
        typeof w.JarvisAndroid.getDeviceContactsJson === 'function'
      ) {
        try {
          if (w.JarvisAndroid.hasContactsPermission()) {
            const raw = w.JarvisAndroid.getDeviceContactsJson('');
            if (raw) {
              const nativeList = JSON.parse(raw);
              if (Array.isArray(nativeList) && nativeList.length > 0) {
                const merged: Contact[] = [...this.contacts];
                const existingNums = new Set(merged.map((c) => c.phoneNumber.replace(/[^0-9]/g, '')));
                for (const nc of nativeList) {
                  if (nc && nc.name && nc.phoneNumber) {
                    const cleanNum = String(nc.phoneNumber).replace(/[^0-9]/g, '');
                    if (!existingNums.has(cleanNum)) {
                      existingNums.add(cleanNum);
                      merged.push({
                        id: String(nc.id || `native_${merged.length}`),
                        name: String(nc.name),
                        phoneNumber: String(nc.phoneNumber),
                        relation: 'Phone Contact',
                        avatarColor: '#06b6d4',
                      });
                    }
                  }
                }
                return merged;
              }
            }
          }
        } catch {}
      }
    }
    return this.contacts;
  }

  public addContact(contact: Omit<Contact, 'id'>): Contact {
    const newContact: Contact = {
      ...contact,
      id: `c_${Date.now()}`,
      avatarColor: contact.avatarColor || '#06b6d4',
    };
    this.contacts.unshift(newContact);
    this.saveContacts();
    return newContact;
  }

  public updateContact(id: string, updates: Partial<Contact>) {
    this.contacts = this.contacts.map((c) => (c.id === id ? { ...c, ...updates } : c));
    this.saveContacts();
  }

  public deleteContact(id: string) {
    this.contacts = this.contacts.filter((c) => c.id !== id);
    this.saveContacts();
  }

  private saveContacts() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.contacts));
      }
    } catch (e) {
      console.warn('Could not save contacts to localStorage:', e);
    }
  }

  public findContact(query: string): Contact | undefined {
    const q = String(query || '').toLowerCase().trim();
    if (!q) return undefined;

    const all = this.getContacts();
    // Direct name match or relation match
    return (
      all.find((c) => String(c?.name || '').toLowerCase() === q) ||
      all.find((c) => {
        const n = String(c?.name || '').toLowerCase();
        return n && (n.includes(q) || q.includes(n));
      }) ||
      all.find((c) => c?.relation && String(c.relation).toLowerCase() === q) ||
      all.find((c) => {
        const rel = String(c?.relation || '').toLowerCase();
        return rel && (rel.includes(q) || q.includes(rel));
      })
    );
  }

  public async findMatchingContactsWithPermission(query: string): Promise<{
    contacts: Contact[];
    permissionDenied: boolean;
    permissionMessage?: string;
  }> {
    const perm = await permissionManager.ensureContactsPermission();
    if (!perm.granted) {
      return {
        contacts: [],
        permissionDenied: true,
        permissionMessage:
          perm.message ||
          'Boss, Contacts access करने के लिए आपकी अनुमति (Contacts Permission) आवश्यक है। बिना आपकी अनुमति के मैं Contacts या Calls access नहीं कर सकता।',
      };
    }

    const q = String(query || '').toLowerCase().trim();
    if (!q) {
      return { contacts: this.getContacts(), permissionDenied: false };
    }

    const candidates: Contact[] = [];
    const seen = new Set<string>();

    // 1. Check native Android ContactsContract if running inside APK
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.getDeviceContactsJson === 'function') {
        try {
          const raw = w.JarvisAndroid.getDeviceContactsJson(q);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              for (const item of parsed) {
                if (item && item.name && item.phoneNumber) {
                  const key = `${String(item.name).toLowerCase()}|${String(item.phoneNumber).replace(/[^0-9]/g, '')}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    candidates.push({
                      id: String(item.id || `nc_${candidates.length}`),
                      name: String(item.name),
                      phoneNumber: String(item.phoneNumber),
                      relation: 'Phone Contact',
                      avatarColor: '#06b6d4',
                    });
                  }
                }
              }
            }
          }
        } catch {}
      }
    }

    // 2. Also check saved JARVIS contacts
    for (const c of this.contacts) {
      const n = String(c?.name || '').toLowerCase();
      const rel = String(c?.relation || '').toLowerCase();
      const num = String(c?.phoneNumber || '');
      if (
        n === q ||
        n.includes(q) ||
        q.includes(n) ||
        (rel && (rel === q || rel.includes(q))) ||
        num.includes(q)
      ) {
        const key = `${n}|${num.replace(/[^0-9]/g, '')}`;
        if (!seen.has(key)) {
          seen.add(key);
          candidates.push(c);
        }
      }
    }

    // If exact match exists and others are not same first-name ambiguity, prioritize exact matches if unambiguous
    const exactMatches = candidates.filter((c) => c.name.toLowerCase() === q);
    if (exactMatches.length === 1 && candidates.length === 1) {
      return { contacts: exactMatches, permissionDenied: false };
    }

    return { contacts: candidates, permissionDenied: false };
  }

  public isWebContactsPickerSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean((navigator as any).contacts && typeof (navigator as any).contacts.select === 'function')
    );
  }

  public async importContactsFromDevice(): Promise<{
    success: boolean;
    importedCount: number;
    totalCount: number;
    message: string;
    pickerSupported?: boolean;
  }> {
    // 1. Ensure permission is marked enabled in permissionManager
    permissionManager.setPermission('contacts_call', true);

    let addedCount = 0;
    const existingClean = new Set(this.contacts.map((c) => c.phoneNumber.replace(/[^0-9]/g, '')));

    // 2. Check Native Android APK bridge
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid) {
        if (typeof w.JarvisAndroid.requestContactsPermission === 'function' && !w.JarvisAndroid.hasContactsPermission?.()) {
          await permissionManager.ensureContactsPermission();
        }
        if (typeof w.JarvisAndroid.getDeviceContactsJson === 'function') {
          try {
            const raw = w.JarvisAndroid.getDeviceContactsJson('');
            if (raw) {
              const list = JSON.parse(raw);
              if (Array.isArray(list) && list.length > 0) {
                for (const item of list) {
                  if (item?.name && item?.phoneNumber) {
                    const clean = String(item.phoneNumber).replace(/[^0-9]/g, '');
                    if (clean && !existingClean.has(clean)) {
                      existingClean.add(clean);
                      const contactName = String(item.name).trim();
                      if (/^(papa|pitaji|dad|father)/i.test(contactName)) {
                        this.updateContactNumberByName('Papa', String(item.phoneNumber).trim());
                      }
                      this.contacts.push({
                        id: `c_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                        name: contactName,
                        phoneNumber: String(item.phoneNumber).trim(),
                        relation: 'Phone Contact',
                        avatarColor: '#06b6d4',
                        isConfigured: true,
                      });
                      addedCount++;
                    }
                  }
                }
                if (addedCount > 0) this.saveContacts();
                return {
                  success: true,
                  importedCount: addedCount,
                  totalCount: this.getContacts().length,
                  message: `Successfully imported ${addedCount} contacts from Android phone directory.`,
                  pickerSupported: true,
                };
              }
            }
          } catch (err: any) {
            console.warn('Native Android contact sync error:', err);
          }
        }
      }
    }

    // 3. Check Web Contacts Picker API (Android Chrome & modern mobile browsers)
    if (this.isWebContactsPickerSupported()) {
      try {
        const props = ['name', 'tel'];
        const selected = await (navigator as any).contacts.select(props, { multiple: true });
        if (Array.isArray(selected) && selected.length > 0) {
          for (const item of selected) {
            const rawName = Array.isArray(item.name) ? item.name[0] : (item.name || 'Contact');
            const rawTel = Array.isArray(item.tel) ? item.tel[0] : (item.tel || '');
            if (rawTel) {
              const clean = String(rawTel).replace(/[^0-9]/g, '');
              if (clean && !existingClean.has(clean)) {
                existingClean.add(clean);
                const contactName = String(rawName).trim() || 'Contact';
                if (/^(papa|pitaji|dad|father)/i.test(contactName)) {
                  this.updateContactNumberByName('Papa', String(rawTel).trim());
                }
                this.contacts.push({
                  id: `c_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                  name: contactName,
                  phoneNumber: String(rawTel).trim(),
                  relation: 'Device Contact',
                  avatarColor: '#06b6d4',
                  isConfigured: true,
                });
                addedCount++;
              }
            }
          }
          if (addedCount > 0) this.saveContacts();
          return {
            success: true,
            importedCount: addedCount,
            totalCount: this.getContacts().length,
            message: `Imported ${addedCount} contacts via device contacts picker.`,
            pickerSupported: true,
          };
        }
      } catch (pickerErr: any) {
        if (pickerErr.name !== 'AbortError') {
          console.warn('Web contacts picker error:', pickerErr);
        }
      }
    }

    return {
      success: addedCount > 0,
      importedCount: addedCount,
      totalCount: this.getContacts().length,
      message: this.isWebContactsPickerSupported()
        ? 'No contacts selected or picker closed.'
        : 'Web Contacts Picker is not supported on this browser. Please enter Papa\'s phone number manually.',
      pickerSupported: this.isWebContactsPickerSupported(),
    };
  }

  public analyzeContacts(): {
    total: number;
    family: Contact[];
    work: Contact[];
    friends: Contact[];
    emergency: Contact[];
    other: Contact[];
    summaryHindi: string;
    analysisReportMarkdown: string;
  } {
    const all = this.getContacts();
    const familyKeywords = ['papa', 'pitaji', 'dad', 'father', 'mummy', 'maa', 'mother', 'mom', 'bhai', 'brother', 'didi', 'sister', 'behan', 'beta', 'beti', 'son', 'daughter', 'chacha', 'mama', 'family', 'ghar'];
    const workKeywords = ['office', 'work', 'kaam', 'sir', 'boss', 'colleague', 'manager', 'company', 'shop', 'dukaan'];
    const friendKeywords = ['friend', 'dost', 'yaar', 'bhaiya', 'buddy', 'partner'];
    const emergencyKeywords = ['emergency', 'police', 'ambulance', 'hospital', 'sos', 'fire', '112', '100', '101', '102'];

    const family: Contact[] = [];
    const work: Contact[] = [];
    const friends: Contact[] = [];
    const emergency: Contact[] = [];
    const other: Contact[] = [];

    for (const c of all) {
      const text = `${c.name} ${c.relation || ''}`.toLowerCase();
      if (emergencyKeywords.some((k) => text.includes(k) || c.phoneNumber.includes(k))) {
        emergency.push(c);
      } else if (familyKeywords.some((k) => text.includes(k))) {
        family.push(c);
      } else if (workKeywords.some((k) => text.includes(k))) {
        work.push(c);
      } else if (friendKeywords.some((k) => text.includes(k))) {
        friends.push(c);
      } else {
        other.push(c);
      }
    }

    const summaryHindi = `Boss, aapke phone directory mein total ${all.length} contacts analyze kiye gaye hain: ${family.length} Family, ${work.length} Work, aur ${friends.length} Friends. Jise bhi call karna ho, bas boliye "Call [Name]" aur JARVIS real call connect kar dega.`;

    const analysisReportMarkdown = `### 📇 Phone Contacts Intelligence Analysis\n\n` +
      `- **Total Contacts Analyzed:** ${all.length}\n` +
      `- 👨‍👩‍👧 **Family Contacts (${family.length}):** ${family.map((c) => c.name).slice(0, 5).join(', ') || 'None'}\n` +
      `- 💼 **Work & Business (${work.length}):** ${work.map((c) => c.name).slice(0, 5).join(', ') || 'None'}\n` +
      `- 🤝 **Friends & Social (${friends.length}):** ${friends.map((c) => c.name).slice(0, 5).join(', ') || 'None'}\n` +
      `- 🚨 **Emergency SOS (${emergency.length}):** ${emergency.map((c) => `${c.name} (${c.phoneNumber})`).join(', ') || '112'}\n\n` +
      `*Kisi bhi contact ko real phone call karne ke liye bas boliye "Call [Name]" ya niche direct dial button dabayein.*`;

    return {
      total: all.length,
      family,
      work,
      friends,
      emergency,
      other,
      summaryHindi,
      analysisReportMarkdown,
    };
  }

  public async syncWithDeviceContactsWithPermission(): Promise<{
    permissionGranted: boolean;
    contacts: Contact[];
    importedCount?: number;
  }> {
    const perm = await permissionManager.ensureContactsPermission();
    if (!perm.granted) {
      return { permissionGranted: false, contacts: this.contacts };
    }
    const importRes = await this.importContactsFromDevice();
    const all = this.getContacts();
    return { permissionGranted: true, contacts: all, importedCount: importRes.importedCount };
  }

  public isNativeAndroidApp(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      return Boolean(w.JarvisAndroid);
    }
    return false;
  }

  public hasDirectCallPermission(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.hasCallPermission === 'function') {
        try {
          return Boolean(w.JarvisAndroid.hasCallPermission());
        } catch {}
      }
    }
    return false;
  }

  public async requestDirectCallPermission(): Promise<boolean> {
    const res = await permissionManager.ensureCallPermission();
    return res.granted;
  }

  public makeCall(phoneNumber: string): {
    success: boolean;
    url: string;
    dialedNumber: string;
    mode: 'direct_call' | 'dialer';
  } {
    const cleanNumber = String(phoneNumber || '').replace(/[^0-9+*#]/g, '');
    if (!cleanNumber) {
      return { success: false, url: '', dialedNumber: '', mode: 'dialer' };
    }
    const telUrl = `tel:${cleanNumber}`;

    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.makeDirectPhoneCall === 'function') {
        try {
          const hasPerm = typeof w.JarvisAndroid.hasCallPermission === 'function' && Boolean(w.JarvisAndroid.hasCallPermission());
          if (!hasPerm && typeof w.JarvisAndroid.requestCallPermission === 'function') {
            w.JarvisAndroid.requestCallPermission();
          }
          const ok = Boolean(w.JarvisAndroid.makeDirectPhoneCall(cleanNumber));
          if (ok) {
            return {
              success: true,
              url: telUrl,
              dialedNumber: cleanNumber,
              mode: hasPerm ? 'direct_call' : 'dialer',
            };
          }
        } catch (e) {
          console.warn('Native makeDirectPhoneCall error:', e);
        }
      }
    }

    try {
      if (typeof document !== 'undefined') {
        const link = document.createElement('a');
        link.href = telUrl;
        link.target = '_top';
        link.rel = 'noopener noreferrer';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
          try {
            if (link.parentNode) link.parentNode.removeChild(link);
          } catch {}
        }, 300);
      } else if (typeof window !== 'undefined') {
        window.location.href = telUrl;
      }
      return { success: true, url: telUrl, dialedNumber: cleanNumber, mode: 'dialer' };
    } catch (e) {
      try {
        if (typeof window !== 'undefined') {
          window.location.href = telUrl;
        }
        return { success: true, url: telUrl, dialedNumber: cleanNumber, mode: 'dialer' };
      } catch {
        console.warn('Failed to dispatch tel intent:', e);
        return { success: false, url: telUrl, dialedNumber: cleanNumber, mode: 'dialer' };
      }
    }
  }
}

export const callManager = new CallManager();
