import { authManager } from './AuthManager';
import { permissionManager } from './PermissionManager';
import { whatsAppNotificationManager } from './WhatsAppNotificationManager';

export interface GmailEmailItem {
  id: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  snippet: string;
  dateStr: string;
  timestamp: number;
  unread: boolean;
  important: boolean;
  hasAttachments: boolean;
  attachmentNames: string[];
  source: 'gmail_oauth_api' | 'android_notification';
  safetyReport: EmailSafetyReport;
}

export interface EmailSafetyReport {
  status: 'suspicious' | 'caution' | 'no_obvious_threats' | 'limited_info';
  indicators: string[];
  summaryHindi: string;
  limitedAnalysis: boolean;
}

const LAST_ANNOUNCED_EMAIL_ID_KEY = 'jarvis_last_announced_gmail_id_v1';

class GmailAssistantManager {
  private cachedEmails: GmailEmailItem[] = [];

  private parseFromHeader(rawFrom: string): { name: string; email: string } {
    const clean = String(rawFrom || '').trim();
    if (!clean) return { name: 'Unknown Sender', email: '' };
    const angleMatch = clean.match(/^(.*?)\s*<([^>]+)>$/);
    if (angleMatch) {
      const namePart = angleMatch[1].replace(/^["']|["']$/g, '').trim();
      const emailPart = angleMatch[2].trim().toLowerCase();
      return {
        name: namePart || emailPart.split('@')[0] || 'Unknown Sender',
        email: emailPart,
      };
    }
    if (clean.includes('@')) {
      return {
        name: clean.split('@')[0],
        email: clean.toLowerCase(),
      };
    }
    return { name: clean, email: '' };
  }

  public analyzeEmailSafety(params: {
    senderName: string;
    senderEmail?: string;
    subject: string;
    bodyOrSnippet: string;
    attachmentNames?: string[];
    isPartialNotification?: boolean;
  }): EmailSafetyReport {
    const indicators: string[] = [];
    const senderName = String(params.senderName || '').trim();
    const senderEmail = String(params.senderEmail || '').trim().toLowerCase();
    const subject = String(params.subject || '').trim();
    const body = String(params.bodyOrSnippet || '').trim();
    const combined = `${senderName} ${senderEmail} ${subject} ${body}`.toLowerCase();
    const attachments = params.attachmentNames || [];

    // 1. Unknown or mismatched sender check
    if (!senderEmail && !params.isPartialNotification) {
      indicators.push('Unknown sender address (भेजने वाले का verified email address उपलब्ध नहीं है)');
    } else if (senderEmail) {
      const domain = senderEmail.split('@')[1] || '';
      const claimsOfficialBrand =
        /\b(sbi|hdfc|icici|axis|paytm|phonepe|gpay|google|amazon|flipkart|netflix|income tax|rbi|bank|support|security)\b/i.test(
          senderName
        );
      const isFreeMailProvider = /^(gmail\.com|yahoo\.com|outlook\.com|hotmail\.com|rediffmail\.com|proton\.me)$/i.test(
        domain
      );
      if (claimsOfficialBrand && isFreeMailProvider) {
        indicators.push(
          `Sender mismatch: नाम "${senderName}" आधिकारिक ब्रांड जैसा है लेकिन सामान्य "${domain}" से भेजा गया है`
        );
      }
      if (/\.(xyz|top|click|loan|work|gq|tk|ml|cf|buzz)$/i.test(domain)) {
        indicators.push(`Suspicious sender domain (.${domain.split('.').pop()})`);
      }
    }

    // 2. Password / OTP / PIN request
    if (
      /\b(otp|one time password|password|cvv|atm pin|upi pin|mpin|passcode|share code|ओटीपी|पासवर्ड)\b/i.test(
        combined
      ) &&
      /\b(share|send|enter|verify|confirm|tell|provide|reply|भेजें|बताएं|दर्ज)\b/i.test(combined)
    ) {
      indicators.push('Password/OTP/PIN request (ईमेल में OTP, Password या PIN की मांग की जा रही है)');
    }

    // 3. Suspicious links
    const urlMatches = combined.match(/https?:\/\/[^\s"'<>]+|www\.[^\s"'<>]+|\bbit\.ly\/[^\s]+|\btinyurl\.com\/[^\s]+/gi);
    if (urlMatches && urlMatches.length > 0) {
      for (const u of urlMatches) {
        const lowerU = u.toLowerCase();
        if (
          lowerU.startsWith('http://') ||
          /\b(bit\.ly|tinyurl\.com|t\.co|rb\.gy|is\.gd|cutt\.ly)\b/.test(lowerU) ||
          /https?:\/\/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/.test(lowerU) ||
          /\.(xyz|top|click|zip|apk)\b/.test(lowerU) ||
          /(login-|verify-|secure-|update-account|kyc-)/.test(lowerU)
        ) {
          indicators.push(`Suspicious link detected (${u.slice(0, 45)})`);
          break;
        }
      }
    }

    // 4. Phishing-like wording
    if (
      /\b(verify your account|account suspended|account blocked|kyc expired|pan card blocked|unusual activity|unauthorized login attempt|confirm your identity|खाता बंद|केवाईसी अपडेट)\b/i.test(
        combined
      )
    ) {
      indicators.push('Phishing-like wording (Account block/KYC/verification का झांसा देने वाली भाषा)');
    }

    // 5. Fake login / payment / prize request
    if (
      /\b(won a lottery|claim your prize|unclaimed reward|urgent payment|click here to login|refund pending|processing fee|इनाम जीता|लॉटरी)\b/i.test(
        combined
      )
    ) {
      indicators.push('Fake login/payment or lottery request (संदिग्ध पेमेंट, रिफंड या इनाम का दावा)');
    }

    // 6. Suspicious attachments
    if (attachments.length > 0) {
      for (const att of attachments) {
        if (/\.(apk|exe|scr|bat|cmd|vbs|js|iso|rar|zip|html|htm)$/i.test(att.trim())) {
          indicators.push(`Suspicious attachment file (${att})`);
        }
      }
    } else if (/\b(invoice\.zip|payment\.exe|update\.apk|document\.html)\b/i.test(combined)) {
      indicators.push('Suspicious attachment reference in text');
    }

    // 7. Urgent pressure tactics
    if (
      /\b(within 24 hours|immediately|urgent action required|act now|final warning|last chance|तुरंत|24 घंटे के भीतर|अंतिम चेतावनी)\b/i.test(
        combined
      )
    ) {
      indicators.push('Urgent pressure tactics (जल्दबाजी या डर पैदा करने वाली भाषा)');
    }

    const limitedAnalysis = Boolean(params.isPartialNotification || (body.length < 25 && !senderEmail));

    if (indicators.length > 0) {
      return {
        status: 'suspicious',
        indicators,
        limitedAnalysis,
        summaryHindi: `Boss, यह email suspicious लग रहा है। Link खोलने या password/OTP देने से पहले sender verify करें। कारण: ${indicators.join('; ')}। (नोट: किसी भी email को 100% safe गारंटी नहीं माना जा सकता।)`,
      };
    }

    if (limitedAnalysis) {
      return {
        status: 'limited_info',
        indicators: [],
        limitedAnalysis: true,
        summaryHindi:
          'Boss, उपलब्ध जानकारी में कोई सीधा phishing या OTP/link खतरा नहीं दिखा, लेकिन पूरी email headers और body उपलब्ध न होने के कारण यह analysis limited है। किसी भी email को 100% safe गारंटी नहीं दिया जा सकता—अंजाने links या attachments खोलने से पहले सावधान रहें।',
      };
    }

    return {
      status: 'no_obvious_threats',
      indicators: [],
      limitedAnalysis: false,
      summaryHindi:
        'Boss, प्राथमिक जांच में इस email में कोई संदिग्ध phishing link, OTP मांग या दबाव बनाने वाली भाषा नहीं मिली। फिर भी ध्यान रखें कि किसी भी email को 100% safe गारंटी नहीं किया जा सकता, इसलिए संवेदनशील जानकारी साझा करने से पहले sender का आधिकारिक email ज़रूर जांचें।',
    };
  }

  public async fetchRecentEmails(maxResults = 5): Promise<{
    authorized: boolean;
    emails: GmailEmailItem[];
    authMessage?: string;
  }> {
    if (!permissionManager.isGranted('gmail_access')) {
      return {
        authorized: false,
        emails: [],
        authMessage:
          'Boss, Gmail Assistant permission JARVIS Settings में बंद है। कृपया Permission Control से Gmail / Email Assistant को ON करें।',
      };
    }

    // 1. Try OAuth Access Token with official Gmail REST API
    let token = authManager.getGmailAccessToken();
    if (token) {
      try {
        const listRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}&q=${encodeURIComponent('in:inbox')}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (listRes.status === 401 || listRes.status === 403) {
          authManager.clearGmailAccessToken();
          token = null;
        } else if (listRes.ok) {
          const listData = await listRes.json();
          const messages: Array<{ id: string }> = Array.isArray(listData?.messages) ? listData.messages : [];
          const items: GmailEmailItem[] = [];

          for (const msgRef of messages.slice(0, maxResults)) {
            try {
              const detailRes = await fetch(
                `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(msgRef.id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
                {
                  headers: {
                    Authorization: `Bearer ${token}`,
                  },
                }
              );
              if (!detailRes.ok) continue;
              const detail = await detailRes.json();
              const headers: Array<{ name: string; value: string }> = detail?.payload?.headers || [];
              const fromRaw = headers.find((h) => h.name.toLowerCase() === 'from')?.value || '';
              const subject =
                headers.find((h) => h.name.toLowerCase() === 'subject')?.value || '(No Subject)';
              const dateStr = headers.find((h) => h.name.toLowerCase() === 'date')?.value || '';
              const snippet = String(detail?.snippet || '').trim();
              const labelIds: string[] = Array.isArray(detail?.labelIds) ? detail.labelIds : [];
              const unread = labelIds.includes('UNREAD');
              const important = labelIds.includes('IMPORTANT') || labelIds.includes('STARRED');
              const internalDate = Number(detail?.internalDate || Date.now());
              const parsedFrom = this.parseFromHeader(fromRaw);

              const safetyReport = this.analyzeEmailSafety({
                senderName: parsedFrom.name,
                senderEmail: parsedFrom.email,
                subject,
                bodyOrSnippet: snippet,
                isPartialNotification: false,
              });

              items.push({
                id: String(detail.id || msgRef.id),
                senderName: parsedFrom.name,
                senderEmail: parsedFrom.email,
                subject,
                snippet,
                dateStr: dateStr || new Date(internalDate).toLocaleString('en-IN'),
                timestamp: internalDate,
                unread,
                important,
                hasAttachments: false,
                attachmentNames: [],
                source: 'gmail_oauth_api',
                safetyReport,
              });
            } catch {}
          }

          this.cachedEmails = items;
          return {
            authorized: true,
            emails: items,
          };
        }
      } catch (err) {
        console.warn('Gmail API fetch error:', err);
      }
    }

    // 2. Check if Android Notification Listener has authorized Gmail notifications on APK
    const allNotifs = whatsAppNotificationManager.getAllNotifications();
    const gmailNotifs = allNotifs.filter(
      (n) =>
        (n.packageName || '') === 'com.google.android.gm' ||
        n.appName.toLowerCase().includes('gmail')
    );

    if (gmailNotifs.length > 0) {
      const items: GmailEmailItem[] = gmailNotifs.map((n, idx) => {
        const latestMsg = n.messages[n.messages.length - 1] || '';
        const allLines = n.messages.join(' — ');
        const subject = latestMsg.split('\n')[0] || latestMsg || 'New Email';
        const parsedFrom = this.parseFromHeader(n.senderName);
        const safetyReport = this.analyzeEmailSafety({
          senderName: parsedFrom.name,
          senderEmail: parsedFrom.email,
          subject,
          bodyOrSnippet: allLines,
          isPartialNotification: true,
        });
        return {
          id: `notif_gmail_${n.id || idx}`,
          senderName: parsedFrom.name,
          senderEmail: parsedFrom.email,
          subject,
          snippet: allLines,
          dateStr: n.timestamp || new Date(n.receivedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          timestamp: n.receivedAt || Date.now(),
          unread: n.unread,
          important: true,
          hasAttachments: false,
          attachmentNames: [],
          source: 'android_notification',
          safetyReport,
        };
      });
      this.cachedEmails = items;
      return {
        authorized: true,
        emails: items,
      };
    }

    return {
      authorized: false,
      emails: [],
      authMessage:
        'Boss, आपके Gmail emails पढ़ने के लिए Google OAuth authorization आवश्यक है (मैं बिना अनुमति के आपके निजी emails एक्सेस नहीं करता)। कृपया Google/Gmail OAuth से साइन-इन करके Gmail read permission दें या Android Notification Access चालू करें।',
    };
  }

  public getCachedLatestEmail(): GmailEmailItem | null {
    return this.cachedEmails.length > 0 ? this.cachedEmails[0] : null;
  }

  public formatNewEmailAnnouncement(email: GmailEmailItem): string {
    const base = `Boss, आपके Gmail पर ${email.senderName} का नया email आया है। Subject ${email.subject} है।`;
    if (email.safetyReport.status === 'suspicious') {
      return `${base} सावधान: यह email suspicious लग रहा है (${email.safetyReport.indicators[0]})। Link खोलने या OTP/password देने से पहले sender verify करें।`;
    }
    return base;
  }

  public checkAndMarkNewEmailForAnnouncement(email: GmailEmailItem): boolean {
    try {
      const lastId = localStorage.getItem(LAST_ANNOUNCED_EMAIL_ID_KEY);
      if (lastId === email.id) return false;
      localStorage.setItem(LAST_ANNOUNCED_EMAIL_ID_KEY, email.id);
      return true;
    } catch {
      return false;
    }
  }
}

export const gmailAssistantManager = new GmailAssistantManager();
