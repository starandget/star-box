import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Chrome,
  Clock,
  CloudDownload,
  CloudUpload,
  Copy,
  Edit3,
  ExternalLink,
  HardDrive,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import { api } from "@/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import type {
  CalendarEventItem,
  CalendarFetchResult,
  ChromeProfileInfo,
  GmailFetchResult,
  GoogleAccountView,
  GoogleQuickLink,
  LocalGoogleDrive,
  ProxyConfig,
  SaveGoogleAccountInput,
  StarBoxProfile,
  ToastNotice,
  TotpCodeView,
} from "@/types";

interface GoogleAccountsPageProps {
  proxyConfig: ProxyConfig | null;
  profile: StarBoxProfile | null;
  onProfileUpdated: (next: StarBoxProfile) => void;
  onGoProxy: () => void;
  showToast: (notice: Omit<ToastNotice, "id">) => void;
  onSummaryChange?: (accountCount: number, unreadCount: number) => void;
}

type GoogleTab = "workspace" | "mail" | "calendar" | "security";

const PRESET_COLORS = [
  "#2563eb",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#ef4444",
  "#64748b",
];

const PRESET_TAGS = ["主号", "工作", "美区", "AI", "开发", "备用"];

const BUILTIN_SERVICES: { label: string; url: string }[] = [
  { label: "Gmail", url: "https://mail.google.com/mail/u/0/#inbox" },
  { label: "Drive", url: "https://drive.google.com" },
  { label: "Calendar", url: "https://calendar.google.com" },
  { label: "Gemini", url: "https://gemini.google.com" },
  { label: "AI Studio", url: "https://aistudio.google.com" },
  { label: "Cloud", url: "https://console.cloud.google.com" },
];

interface AccountFormState {
  id: string | null;
  email: string;
  label: string;
  tagsText: string;
  color: string;
  chromeProfileDir: string;
  chromeProfileName: string;
  avatarDataUrl: string;
  recoveryEmail: string;
  subscriptionNote: string;
  notes: string;
  customLinks: GoogleQuickLink[];
  hasTotp: boolean;
  hasImapPassword: boolean;
  hasCalendarIcs: boolean;
  totpInput: string;
  clearTotp: boolean;
  imapAppPassword: string;
  clearImapPassword: boolean;
  calendarIcsUrl: string;
  clearCalendarIcs: boolean;
}

function emptyFormState(): AccountFormState {
  return {
    id: null,
    email: "",
    label: "",
    tagsText: "",
    color: PRESET_COLORS[0],
    chromeProfileDir: "",
    chromeProfileName: "",
    avatarDataUrl: "",
    recoveryEmail: "",
    subscriptionNote: "",
    notes: "",
    customLinks: [],
    hasTotp: false,
    hasImapPassword: false,
    hasCalendarIcs: false,
    totpInput: "",
    clearTotp: false,
    imapAppPassword: "",
    clearImapPassword: false,
    calendarIcsUrl: "",
    clearCalendarIcs: false,
  };
}

function accountToForm(acc: GoogleAccountView): AccountFormState {
  return {
    id: acc.id,
    email: acc.email,
    label: acc.label,
    tagsText: acc.tags.join(", "),
    color: acc.color || PRESET_COLORS[0],
    chromeProfileDir: acc.chrome_profile_dir || "",
    chromeProfileName: acc.chrome_profile_name || "",
    avatarDataUrl: acc.avatar_data_url || "",
    recoveryEmail: acc.recovery_email || "",
    subscriptionNote: acc.subscription_note || "",
    notes: acc.notes || "",
    customLinks: acc.custom_links || [],
    hasTotp: acc.has_totp,
    hasImapPassword: acc.has_imap_password,
    hasCalendarIcs: acc.has_calendar_ics,
    totpInput: "",
    clearTotp: false,
    imapAppPassword: "",
    clearImapPassword: false,
    calendarIcsUrl: "",
    clearCalendarIcs: false,
  };
}

function formatTotpCode(code: string): string {
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  return code;
}

function formatRelativeDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function localDayKey(isoOrDate: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) return isoOrDate;
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatEventTimeRange(ev: CalendarEventItem): string {
  if (ev.all_day) return "全天";
  const s = new Date(ev.start_iso);
  if (Number.isNaN(s.getTime())) return ev.start_iso;
  const startStr = s.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (!ev.end_iso) return startStr;
  const e = new Date(ev.end_iso);
  if (Number.isNaN(e.getTime())) return startStr;
  const endStr = e.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${startStr} - ${endStr}`;
}

export function GoogleAccountsPage({
  proxyConfig,
  profile,
  onProfileUpdated,
  onGoProxy,
  showToast,
  onSummaryChange,
}: GoogleAccountsPageProps) {
  const [tab, setTab] = useState<GoogleTab>("workspace");
  const [accounts, setAccounts] = useState<GoogleAccountView[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [chromeProfiles, setChromeProfiles] = useState<ChromeProfileInfo[]>([]);
  const [scanningChrome, setScanningChrome] = useState(false);

  const [totpMap, setTotpMap] = useState<Record<string, TotpCodeView>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [selectedTag, setSelectedTag] = useState<string>("all");

  // Mail state
  const [gmailData, setGmailData] = useState<GmailFetchResult | null>(null);
  const [loadingMail, setLoadingMail] = useState(false);
  const [mailError, setMailError] = useState<string | null>(null);
  const [mailAccountFilter, setMailAccountFilter] = useState<string>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);

  // Calendar state
  const [calendarData, setCalendarData] = useState<CalendarFetchResult | null>(null);
  const [loadingCalendar, setLoadingCalendar] = useState(false);
  const [calendarError, setCalendarError] = useState<string | null>(null);

  // Drive & Security state
  const [drives, setDrives] = useState<LocalGoogleDrive[]>([]);
  const [scanningDrives, setScanningDrives] = useState(false);
  const [syncingDrivePath, setSyncingDrivePath] = useState<string | null>(null);
  const [openGuide, setOpenGuide] = useState<"imap" | "ics" | "totp" | null>("imap");

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<AccountFormState>(emptyFormState);
  const [savingForm, setSavingForm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [testingImap, setTestingImap] = useState(false);
  const [imapTestNotice, setImapTestNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [testingIcs, setTestingIcs] = useState(false);
  const [icsTestNotice, setIcsTestNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const totpFetchingRef = useRef(false);

  const refreshTotpCodes = useCallback(async () => {
    if (totpFetchingRef.current) return;
    totpFetchingRef.current = true;
    try {
      const list = await api.getTotpCodes();
      const map: Record<string, TotpCodeView> = {};
      for (const item of list) {
        map[item.account_id] = item;
      }
      setTotpMap(map);
    } catch (e) {
      console.error("getTotpCodes failed:", e);
    } finally {
      totpFetchingRef.current = false;
    }
  }, []);

  const loadAccountsAndChrome = useCallback(async () => {
    setLoadingAccounts(true);
    try {
      const [accs, profiles] = await Promise.all([
        api.listGoogleAccounts(),
        api.scanChromeProfiles().catch(() => []),
      ]);
      setAccounts(accs);
      setChromeProfiles(profiles);
      if (accs.some((a) => a.has_totp)) {
        await refreshTotpCodes();
      } else {
        setTotpMap({});
      }
    } catch (e) {
      showToast({ title: "加载 Google 账号失败", description: String(e) });
    } finally {
      setLoadingAccounts(false);
    }
  }, [refreshTotpCodes, showToast]);

  const refreshDrives = useCallback(async () => {
    setScanningDrives(true);
    try {
      const list = await api.scanGoogleDrives();
      setDrives(list);
    } catch (e) {
      console.error("scanGoogleDrives failed:", e);
    } finally {
      setScanningDrives(false);
    }
  }, []);

  useEffect(() => {
    void loadAccountsAndChrome();
    void refreshDrives();
  }, [loadAccountsAndChrome, refreshDrives]);

  // Update sidebar summary badges
  useEffect(() => {
    const totalUnread =
      gmailData?.statuses.reduce((sum, s) => sum + (s.error ? 0 : s.unread_count), 0) ?? 0;
    onSummaryChange?.(accounts.length, totalUnread);
  }, [accounts.length, gmailData, onSummaryChange]);

  // 1-second TOTP countdown timer
  const hasAnyTotp = useMemo(() => accounts.some((a) => a.has_totp), [accounts]);
  useEffect(() => {
    if (!hasAnyTotp) return;
    const timer = window.setInterval(() => {
      let needRefresh = false;
      setTotpMap((prev) => {
        const next: Record<string, TotpCodeView> = {};
        for (const [id, item] of Object.entries(prev)) {
          if (item.remaining_seconds <= 1) {
            needRefresh = true;
            next[id] = { ...item, remaining_seconds: 0 };
          } else {
            next[id] = {
              ...item,
              remaining_seconds: item.remaining_seconds - 1,
            };
          }
        }
        return next;
      });
      if (needRefresh) {
        void refreshTotpCodes();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasAnyTotp, refreshTotpCodes]);

  const handleCopy = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1600);
      showToast({ title: `已复制 ${label}` });
    } catch {
      showToast({ title: "复制失败", description: "请检查剪贴板权限" });
    }
  };

  const handleOpenService = async (
    chromeProfileDir: string | null | undefined,
    url: string
  ) => {
    try {
      if (chromeProfileDir) {
        await api.openInChromeProfile(chromeProfileDir, url);
      } else {
        await api.openExternal(url);
      }
    } catch (e) {
      showToast({ title: "打开链接失败", description: String(e) });
    }
  };

  const handleScanChrome = async () => {
    setScanningChrome(true);
    try {
      const profiles = await api.scanChromeProfiles();
      setChromeProfiles(profiles);
      showToast({
        title:
          profiles.length > 0
            ? `发现 ${profiles.length} 个 Chrome 个人资料`
            : "未检测到本地 Chrome 个人资料",
      });
    } catch (e) {
      showToast({ title: "扫描 Chrome 失败", description: String(e) });
    } finally {
      setScanningChrome(false);
    }
  };

  const unimportedProfiles = useMemo(() => {
    return chromeProfiles.filter((p) => {
      const matchDir = accounts.some((a) => a.chrome_profile_dir === p.profile_dir);
      const matchEmail =
        p.email &&
        accounts.some((a) => a.email.toLowerCase() === p.email!.toLowerCase());
      return !matchDir && !matchEmail;
    });
  }, [accounts, chromeProfiles]);

  const handleImportProfile = async (cp: ChromeProfileInfo, idxOffset = 0) => {
    const email = cp.email?.trim() || `${cp.profile_dir.toLowerCase()}@gmail.com`;
    const color =
      PRESET_COLORS[(accounts.length + idxOffset) % PRESET_COLORS.length];
    try {
      await api.saveGoogleAccount({
        email,
        label: cp.gaia_name || cp.name || cp.profile_dir,
        tags: [],
        color,
        chrome_profile_dir: cp.profile_dir,
        chrome_profile_name: cp.name,
        avatar_data_url: cp.avatar_data_url,
        custom_links: [],
      });
      await loadAccountsAndChrome();
      showToast({ title: `已导入 Chrome 账号 ${cp.name}` });
    } catch (e) {
      showToast({ title: "导入失败", description: String(e) });
    }
  };

  const handleImportAllProfiles = async () => {
    let imported = 0;
    for (let i = 0; i < unimportedProfiles.length; i++) {
      const cp = unimportedProfiles[i];
      if (!cp.email) continue;
      try {
        await api.saveGoogleAccount({
          email: cp.email,
          label: cp.gaia_name || cp.name || cp.profile_dir,
          tags: [],
          color: PRESET_COLORS[(accounts.length + i) % PRESET_COLORS.length],
          chrome_profile_dir: cp.profile_dir,
          chrome_profile_name: cp.name,
          avatar_data_url: cp.avatar_data_url,
          custom_links: [],
        });
        imported += 1;
      } catch {
        // skip duplicate/invalid
      }
    }
    await loadAccountsAndChrome();
    showToast({
      title:
        imported > 0
          ? `已批量导入 ${imported} 个 Chrome 账号`
          : "没有带邮箱的 Chrome 账号可批量导入，请手动添加",
    });
  };

  const handleRefreshMail = useCallback(async () => {
    setLoadingMail(true);
    setMailError(null);
    try {
      const res = await api.fetchGmailInbox(12);
      setGmailData(res);
    } catch (e) {
      setMailError(String(e));
    } finally {
      setLoadingMail(false);
    }
  }, []);

  const handleRefreshCalendar = useCallback(async () => {
    setLoadingCalendar(true);
    setCalendarError(null);
    try {
      const res = await api.fetchGoogleCalendars(14);
      setCalendarData(res);
    } catch (e) {
      setCalendarError(String(e));
    } finally {
      setLoadingCalendar(false);
    }
  }, []);

  const handleRefreshAll = async () => {
    const tasks: Promise<unknown>[] = [loadAccountsAndChrome(), refreshDrives()];
    if (accounts.some((a) => a.has_imap_password)) {
      tasks.push(handleRefreshMail());
    }
    if (accounts.some((a) => a.has_calendar_ics)) {
      tasks.push(handleRefreshCalendar());
    }
    await Promise.allSettled(tasks);
  };

  // Auto-fetch mail/calendar when switching tabs if configured and not yet loaded
  useEffect(() => {
    if (
      tab === "mail" &&
      !gmailData &&
      !loadingMail &&
      accounts.some((a) => a.has_imap_password)
    ) {
      void handleRefreshMail();
    }
    if (
      tab === "calendar" &&
      !calendarData &&
      !loadingCalendar &&
      accounts.some((a) => a.has_calendar_ics)
    ) {
      void handleRefreshCalendar();
    }
  }, [
    tab,
    gmailData,
    loadingMail,
    calendarData,
    loadingCalendar,
    accounts,
    handleRefreshMail,
    handleRefreshCalendar,
  ]);

  const openAddModal = () => {
    setForm({
      ...emptyFormState(),
      color: PRESET_COLORS[accounts.length % PRESET_COLORS.length],
    });
    setFormError(null);
    setImapTestNotice(null);
    setIcsTestNotice(null);
    setModalOpen(true);
  };

  const openEditModal = (acc: GoogleAccountView) => {
    setForm(accountToForm(acc));
    setFormError(null);
    setImapTestNotice(null);
    setIcsTestNotice(null);
    setModalOpen(true);
  };

  const handleSelectChromeProfileInForm = (dir: string) => {
    if (!dir) {
      setForm((f) => ({ ...f, chromeProfileDir: "", chromeProfileName: "" }));
      return;
    }
    const found = chromeProfiles.find((p) => p.profile_dir === dir);
    setForm((f) => ({
      ...f,
      chromeProfileDir: dir,
      chromeProfileName: found?.name || dir,
      email: f.email || found?.email || "",
      label: f.label || found?.gaia_name || found?.name || "",
      avatarDataUrl: f.avatarDataUrl || found?.avatar_data_url || "",
    }));
  };

  const handleTogglePresetTag = (tag: string) => {
    const current = form.tagsText
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = current.includes(tag);
    const next = exists ? current.filter((t) => t !== tag) : [...current, tag];
    setForm((f) => ({ ...f, tagsText: next.join(", ") }));
  };

  const handleTestImapInForm = async () => {
    setTestingImap(true);
    setImapTestNotice(null);
    try {
      const res = await api.testGmailImap({
        accountId: form.id,
        email: form.email.trim() || null,
        appPassword: form.imapAppPassword.trim() || null,
      });
      if (res.ok) {
        setImapTestNotice({
          ok: true,
          text: `连接成功（未读 ${res.unread_count} / 收件箱共 ${res.total_messages} 封 · ${res.proxy_used}）`,
        });
      } else {
        setImapTestNotice({
          ok: false,
          text: res.error || "连接失败",
        });
      }
    } catch (e) {
      setImapTestNotice({ ok: false, text: String(e) });
    } finally {
      setTestingImap(false);
    }
  };

  const handleTestIcsInForm = async () => {
    setTestingIcs(true);
    setIcsTestNotice(null);
    try {
      const res = await api.testCalendarIcs({
        accountId: form.id,
        icsUrl: form.calendarIcsUrl.trim() || null,
      });
      if (res.ok) {
        setIcsTestNotice({
          ok: true,
          text: `订阅有效，未来 30 天共识别 ${res.event_count} 条日程（${res.proxy_used}）`,
        });
      } else {
        setIcsTestNotice({
          ok: false,
          text: res.error || "订阅校验失败",
        });
      }
    } catch (e) {
      setIcsTestNotice({ ok: false, text: String(e) });
    } finally {
      setTestingIcs(false);
    }
  };

  const handleSaveForm = async () => {
    setFormError(null);
    const email = form.email.trim();
    if (!email || !email.includes("@")) {
      setFormError("请输入有效的 Google 邮箱地址");
      return;
    }
    setSavingForm(true);
    try {
      const tags = form.tagsText
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const payload: SaveGoogleAccountInput = {
        id: form.id,
        email,
        label: form.label.trim() || email.split("@")[0],
        tags,
        color: form.color,
        chrome_profile_dir: form.chromeProfileDir || null,
        chrome_profile_name: form.chromeProfileName || null,
        avatar_data_url: form.avatarDataUrl || null,
        recovery_email: form.recoveryEmail.trim() || null,
        subscription_note: form.subscriptionNote.trim() || null,
        notes: form.notes.trim() || null,
        custom_links: form.customLinks.filter(
          (l) => l.label.trim() && l.url.trim()
        ),
        totp_input: form.totpInput.trim() || null,
        clear_totp: form.clearTotp,
        imap_app_password: form.imapAppPassword.trim() || null,
        clear_imap_app_password: form.clearImapPassword,
        calendar_ics_url: form.calendarIcsUrl.trim() || null,
        clear_calendar_ics_url: form.clearCalendarIcs,
      };
      await api.saveGoogleAccount(payload);
      setModalOpen(false);
      await loadAccountsAndChrome();
      showToast({ title: form.id ? "账号已更新" : "已添加 Google 账号" });
    } catch (e) {
      setFormError(String(e));
    } finally {
      setSavingForm(false);
    }
  };

  const handleDeleteAccount = async (acc: GoogleAccountView) => {
    try {
      await api.deleteGoogleAccount(acc.id);
      await loadAccountsAndChrome();
      showToast({ title: `已移除账号 ${acc.email}` });
    } catch (e) {
      showToast({ title: "删除失败", description: String(e) });
    }
  };

  const handleDriveSync = async (
    drive: LocalGoogleDrive,
    direction: "push" | "pull"
  ) => {
    if (direction === "push" && !profile) return;
    setSyncingDrivePath(drive.my_drive_path);
    try {
      const next = await api.syncProfileGoogleDrive(
        drive.my_drive_path,
        direction,
        direction === "push" ? profile! : undefined
      );
      onProfileUpdated(next);
      await refreshDrives();
      showToast({
        title:
          direction === "push"
            ? `已备份软件清单到 ${drive.email} 的 Google Drive`
            : `已从 ${drive.email} 的 Google Drive 恢复清单`,
      });
    } catch (e) {
      showToast({ title: "Google Drive 同步失败", description: String(e) });
    } finally {
      setSyncingDrivePath(null);
    }
  };

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const a of accounts) {
      for (const t of a.tags) set.add(t);
    }
    return Array.from(set);
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (selectedTag !== "all" && !a.tags.includes(selectedTag)) return false;
      if (!q) return true;
      return (
        a.email.toLowerCase().includes(q) ||
        a.label.toLowerCase().includes(q) ||
        a.tags.some((t) => t.toLowerCase().includes(q)) ||
        (a.notes || "").toLowerCase().includes(q)
      );
    });
  }, [accounts, search, selectedTag]);

  const unreadByAccount = useMemo(() => {
    const map: Record<string, number> = {};
    if (!gmailData) return map;
    for (const s of gmailData.statuses) {
      if (!s.error) map[s.account_id] = s.unread_count;
    }
    return map;
  }, [gmailData]);

  const filteredMails = useMemo(() => {
    if (!gmailData) return [];
    return gmailData.messages.filter((m) => {
      if (mailAccountFilter !== "all" && m.account_id !== mailAccountFilter) {
        return false;
      }
      if (unreadOnly && !m.unread) return false;
      return true;
    });
  }, [gmailData, mailAccountFilter, unreadOnly]);

  const groupedCalendarEvents = useMemo(() => {
    if (!calendarData) return { today: [], tomorrow: [], upcoming: [] };
    const now = new Date();
    const todayKey = localDayKey(now.toISOString());
    const tmr = new Date(now);
    tmr.setDate(tmr.getDate() + 1);
    const tomorrowKey = localDayKey(tmr.toISOString());

    const today: CalendarEventItem[] = [];
    const tomorrow: CalendarEventItem[] = [];
    const upcoming: CalendarEventItem[] = [];

    for (const ev of calendarData.events) {
      const k = localDayKey(ev.start_iso);
      if (k === todayKey) today.push(ev);
      else if (k === tomorrowKey) tomorrow.push(ev);
      else if (k > tomorrowKey) upcoming.push(ev);
    }
    return { today, tomorrow, upcoming };
  }, [calendarData]);

  const imapConfiguredCount = accounts.filter((a) => a.has_imap_password).length;
  const icsConfiguredCount = accounts.filter((a) => a.has_calendar_ics).length;

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-7 py-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight">Google 账号中心</h2>
            <Badge variant="secondary" className="text-[11px]">
              {accounts.length} 个账号
            </Badge>
            <button
              type="button"
              onClick={onGoProxy}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                proxyConfig?.enabled && proxyConfig.url
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-border bg-muted/60 text-muted-foreground hover:text-foreground"
              )}
              title="点击前往设置下载加速代理（Gmail IMAP 与日历抓取会自动复用）"
            >
              <Wifi className="h-3 w-3" />
              <span>
                {proxyConfig?.enabled && proxyConfig.url
                  ? `代理中 ${proxyConfig.url}`
                  : "直连模式"}
              </span>
            </button>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Chrome 多账号工作区 · 本地钥匙串 2FA · 只读 Gmail 验证码与日程聚合
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={scanningChrome}
            onClick={handleScanChrome}
          >
            {scanningChrome ? <Spinner /> : <Chrome className="h-3.5 w-3.5" />}
            扫描 Chrome
          </Button>
          <Button size="sm" variant="outline" onClick={handleRefreshAll}>
            <RefreshCw className="h-3.5 w-3.5" />
            全部刷新
          </Button>
          <Button size="sm" onClick={openAddModal}>
            <Plus className="h-3.5 w-3.5" />
            添加账号
          </Button>
        </div>
      </header>

      {/* Sub-Tabs */}
      <div className="flex shrink-0 items-center gap-1 border-b border-border bg-muted/30 px-7 py-2">
        {(
          [
            ["workspace", "账号工作区", Chrome, accounts.length],
            [
              "mail",
              "邮件与验证码",
              Mail,
              gmailData?.verification_codes.length ?? 0,
            ],
            [
              "calendar",
              "多账号日程",
              Calendar,
              calendarData?.events.length ?? 0,
            ],
            ["security", "同步与安全", ShieldCheck, drives.length],
          ] as const
        ).map(([id, label, Icon, badgeCount]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                active
                  ? "bg-card text-foreground shadow-2xs border border-border"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
              {badgeCount > 0 && (
                <span className="rounded-full bg-muted px-1.5 py-0.2 text-[10px] tabular-nums text-muted-foreground">
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Main Scroll Content */}
      <div className="flex-1 overflow-y-auto px-7 py-5">
        <div className="mx-auto max-w-5xl space-y-5">
          {/* TAB 1: WORKSPACE */}
          {tab === "workspace" && (
            <>
              {/* Newly discovered Chrome profiles banner */}
              {unimportedProfiles.length > 0 && (
                <Card className="border-blue-500/25 bg-blue-500/[0.04]">
                  <CardContent className="flex flex-col gap-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                        <Chrome className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        <span>
                          检测到 {unimportedProfiles.length} 个未导入的本机 Chrome 个人资料
                        </span>
                      </div>
                      {unimportedProfiles.some((p) => p.email) && (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 text-xs"
                          onClick={handleImportAllProfiles}
                        >
                          <Sparkles className="h-3 w-3" />
                          全部一键导入
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {unimportedProfiles.map((cp, i) => (
                        <div
                          key={cp.profile_dir}
                          className="flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs"
                        >
                          {cp.avatar_data_url ? (
                            <img
                              src={cp.avatar_data_url}
                              alt={cp.name}
                              className="h-5 w-5 rounded-full object-cover"
                            />
                          ) : (
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-muted text-[10px] font-semibold">
                              {cp.name.slice(0, 1).toUpperCase()}
                            </span>
                          )}
                          <div className="leading-tight">
                            <div className="font-medium text-foreground">
                              {cp.gaia_name || cp.name}
                            </div>
                            <div className="text-[10.5px] text-muted-foreground">
                              {cp.email || cp.profile_dir}
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            className="ml-1 h-6 px-2 text-[11px]"
                            onClick={() => handleImportProfile(cp, i)}
                          >
                            导入
                          </Button>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Search & Tag Filter */}
              {accounts.length > 0 && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative min-w-[220px] flex-1 max-w-xs">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="搜索邮箱、别名、标签或备注..."
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedTag("all")}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                        selectedTag === "all"
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      )}
                    >
                      全部
                    </button>
                    {allTags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setSelectedTag((prev) => (prev === tag ? "all" : tag))
                        }
                        className={cn(
                          "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                          selectedTag === tag
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Empty state */}
              {loadingAccounts ? (
                <div className="flex items-center justify-center py-16 text-xs text-muted-foreground">
                  <Spinner />
                  <span className="ml-2">正在加载 Google 账号工作区...</span>
                </div>
              ) : accounts.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
                      <KeyRound className="h-6 w-6 text-muted-foreground" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold">还没有添加 Google 账号</h3>
                      <p className="max-w-md text-xs text-muted-foreground">
                        你可以从上方导入本机 Chrome 个人资料，或点击「添加账号」手动录入。
                        支持一键隔离浏览器启动、本地 2FA 验证码、Gmail 验证码提取与日历聚合。
                      </p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <Button size="sm" variant="outline" onClick={handleScanChrome}>
                        <Chrome className="h-3.5 w-3.5" />
                        扫描 Chrome 账号
                      </Button>
                      <Button size="sm" onClick={openAddModal}>
                        <Plus className="h-3.5 w-3.5" />
                        手动添加账号
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {filteredAccounts.map((acc) => {
                    const totp = totpMap[acc.id];
                    const unread = unreadByAccount[acc.id];
                    const pct = totp
                      ? Math.round((totp.remaining_seconds / totp.period) * 100)
                      : 0;

                    return (
                      <Card key={acc.id} className="overflow-hidden">
                        <div
                          className="h-1 w-full"
                          style={{ backgroundColor: acc.color }}
                        />
                        <CardContent className="space-y-3.5 p-4">
                          {/* Top Row */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-3">
                              {acc.avatar_data_url ? (
                                <img
                                  src={acc.avatar_data_url}
                                  alt={acc.label}
                                  className="h-10 w-10 shrink-0 rounded-full border border-border object-cover"
                                />
                              ) : (
                                <div
                                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                                  style={{ backgroundColor: acc.color }}
                                >
                                  {acc.label.slice(0, 1).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <h3 className="truncate text-sm font-semibold text-foreground">
                                    {acc.label}
                                  </h3>
                                  {typeof unread === "number" && unread > 0 && (
                                    <Badge variant="info" className="text-[10px]">
                                      {unread} 未读
                                    </Badge>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopy(`email-${acc.id}`, acc.email, "邮箱")
                                  }
                                  className="group mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                                  title="点击复制邮箱"
                                >
                                  <span className="truncate">{acc.email}</span>
                                  {copiedKey === `email-${acc.id}` ? (
                                    <Check className="h-3 w-3 shrink-0 text-emerald-500" />
                                  ) : (
                                    <Copy className="h-3 w-3 shrink-0 opacity-0 group-hover:opacity-100" />
                                  )}
                                </button>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 w-7 p-0"
                                title="编辑账号"
                                onClick={() => openEditModal(acc)}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                                title="删除账号"
                                onClick={() => handleDeleteAccount(acc)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>

                          {/* Badges & Metadata */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {acc.chrome_profile_dir ? (
                              <Badge variant="secondary" className="gap-1 text-[10.5px]">
                                <Chrome className="h-3 w-3" />
                                {acc.chrome_profile_name || acc.chrome_profile_dir}
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[10.5px] text-muted-foreground">
                                未绑定 Chrome
                              </Badge>
                            )}
                            {acc.drive_local_path && (
                              <Badge variant="success" className="gap-1 text-[10.5px]">
                                <HardDrive className="h-3 w-3" />
                                Drive 已挂载
                              </Badge>
                            )}
                            {acc.has_imap_password && (
                              <Badge variant="outline" className="gap-1 text-[10.5px]">
                                <Mail className="h-3 w-3" />
                                Gmail
                              </Badge>
                            )}
                            {acc.has_calendar_ics && (
                              <Badge variant="outline" className="gap-1 text-[10.5px]">
                                <Calendar className="h-3 w-3" />
                                日历
                              </Badge>
                            )}
                            {acc.tags.map((t) => (
                              <Badge key={t} variant="secondary" className="text-[10.5px]">
                                {t}
                              </Badge>
                            ))}
                          </div>

                          {/* Live 2FA TOTP Strip */}
                          {acc.has_totp && (
                            <div className="rounded-lg border border-border bg-muted/40 px-3 py-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <KeyRound className="h-3.5 w-3.5 text-primary" />
                                  <span className="text-[11px] font-medium text-muted-foreground">
                                    2FA 动态码
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      totp &&
                                      handleCopy(
                                        `totp-${acc.id}`,
                                        totp.code,
                                        `${acc.label} 验证码`
                                      )
                                    }
                                    className="font-mono text-base font-bold tracking-wider text-foreground hover:text-primary cursor-pointer"
                                    title="点击复制验证码"
                                  >
                                    {totp ? formatTotpCode(totp.code) : "------"}
                                  </button>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span
                                    className={cn(
                                      "text-[11px] tabular-nums font-medium",
                                      totp && totp.remaining_seconds <= 5
                                        ? "text-amber-600 dark:text-amber-400"
                                        : "text-muted-foreground"
                                    )}
                                  >
                                    {totp ? `${totp.remaining_seconds}s` : "--"}
                                  </span>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 px-2 text-[11px]"
                                    disabled={!totp}
                                    onClick={() =>
                                      totp &&
                                      handleCopy(
                                        `totp-${acc.id}`,
                                        totp.code,
                                        `${acc.label} 验证码`
                                      )
                                    }
                                  >
                                    {copiedKey === `totp-${acc.id}` ? (
                                      <Check className="h-3 w-3 text-emerald-500" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </Button>
                                </div>
                              </div>
                              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-muted">
                                <div
                                  className={cn(
                                    "h-full transition-all duration-700",
                                    totp && totp.remaining_seconds <= 5
                                      ? "bg-amber-500"
                                      : "bg-primary"
                                  )}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          )}

                          {/* Quick Launch Services */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {BUILTIN_SERVICES.map((svc) => (
                              <button
                                key={svc.label}
                                type="button"
                                onClick={() =>
                                  handleOpenService(acc.chrome_profile_dir, svc.url)
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground/90 transition-colors hover:bg-muted cursor-pointer"
                                title={
                                  acc.chrome_profile_dir
                                    ? `在 Chrome「${acc.chrome_profile_name || acc.chrome_profile_dir}」中打开 ${svc.label}`
                                    : `在默认浏览器打开 ${svc.label}`
                                }
                              >
                                <span>{svc.label}</span>
                                <ExternalLink className="h-2.5 w-2.5 opacity-55" />
                              </button>
                            ))}
                            {acc.custom_links.map((link) => (
                              <button
                                key={link.id}
                                type="button"
                                onClick={() =>
                                  handleOpenService(acc.chrome_profile_dir, link.url)
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-blue-500/25 bg-blue-500/5 px-2 py-1 text-[11px] font-medium text-blue-700 transition-colors hover:bg-blue-500/10 dark:text-blue-300 cursor-pointer"
                              >
                                <span>{link.label}</span>
                                <ExternalLink className="h-2.5 w-2.5 opacity-65" />
                              </button>
                            ))}
                          </div>

                          {/* Ledger notes */}
                          {(acc.subscription_note || acc.recovery_email || acc.notes) && (
                            <div className="space-y-0.5 border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                              {acc.subscription_note && (
                                <div>订阅：{acc.subscription_note}</div>
                              )}
                              {acc.recovery_email && (
                                <div>辅助邮箱：{acc.recovery_email}</div>
                              )}
                              {acc.notes && <div className="truncate">备注：{acc.notes}</div>}
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* TAB 2: MAIL & OTP */}
          {tab === "mail" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMailAccountFilter("all")}
                    className={cn(
                      "rounded-full px-2.5 py-1 text-xs font-medium cursor-pointer",
                      mailAccountFilter === "all"
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    )}
                  >
                    全部账号
                  </button>
                  {accounts
                    .filter((a) => a.has_imap_password)
                    .map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setMailAccountFilter(a.id)}
                        className={cn(
                          "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium cursor-pointer",
                          mailAccountFilter === a.id
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: a.color }}
                        />
                        <span>{a.label}</span>
                        {typeof unreadByAccount[a.id] === "number" && (
                          <span className="opacity-75">({unreadByAccount[a.id]})</span>
                        )}
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => setUnreadOnly((v) => !v)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer",
                      unreadOnly
                        ? "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                        : "border-border text-muted-foreground hover:text-foreground"
                    )}
                  >
                    仅看未读
                  </button>
                </div>

                <Button
                  size="sm"
                  disabled={loadingMail || imapConfiguredCount === 0}
                  onClick={handleRefreshMail}
                >
                  {loadingMail ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />}
                  刷新收件箱
                </Button>
              </div>

              {imapConfiguredCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
                    <Mail className="h-8 w-8 text-muted-foreground" />
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold">尚未配置 Gmail 应用专用密码</h3>
                      <p className="max-w-md text-xs text-muted-foreground">
                        采用标准只读 IMAP 协议（不会修改未读状态，无需任何 OAuth 审核）。
                        在账号编辑中填入 Google 16 位「应用专用密码」即可聚合未读邮件并自动提取验证码。
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setOpenGuide("imap");
                        setTab("security");
                      }}
                    >
                      查看 1 分钟配置指引
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                <>
                  {mailError && (
                    <Alert variant="destructive">
                      <AlertCircle className="h-4 w-4" />
                      <AlertDescription>{mailError}</AlertDescription>
                    </Alert>
                  )}

                  {/* Per-account fetch status */}
                  {gmailData && gmailData.statuses.some((s) => s.error) && (
                    <div className="space-y-2">
                      {gmailData.statuses
                        .filter((s) => s.error)
                        .map((s) => (
                          <Alert key={s.account_id} variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>
                              <span className="font-semibold">{s.label} ({s.email})</span>：{s.error}
                            </AlertDescription>
                          </Alert>
                        ))}
                    </div>
                  )}

                  {/* Verification Codes Highlight */}
                  {gmailData && gmailData.verification_codes.length > 0 && (
                    <Card className="border-emerald-500/30 bg-emerald-500/[0.04]">
                      <CardHeader className="pb-2">
                        <CardTitle className="flex items-center gap-2 text-sm">
                          <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                          近期识别到的邮件验证码
                        </CardTitle>
                        <CardDescription>
                          自动从各账号近期收件箱提取，点击即可复制（只读抓取，不标记已读）
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {gmailData.verification_codes.map((m) => (
                          <div
                            key={`${m.account_id}-${m.uid}`}
                            className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: m.account_color }}
                                />
                                <span className="truncate text-[11px] font-medium text-muted-foreground">
                                  {m.account_label} · {formatRelativeDate(m.date_iso)}
                                </span>
                              </div>
                              <div className="mt-0.5 truncate text-xs font-medium text-foreground">
                                {m.subject}
                              </div>
                              <div className="truncate text-[11px] text-muted-foreground">
                                {m.from}
                              </div>
                            </div>
                            <Button
                              size="sm"
                              variant="secondary"
                              className="shrink-0 font-mono text-sm font-bold"
                              onClick={() =>
                                handleCopy(
                                  `otp-mail-${m.account_id}-${m.uid}`,
                                  m.extracted_code!,
                                  "邮件验证码"
                                )
                              }
                            >
                              <span>{m.extracted_code}</span>
                              {copiedKey === `otp-mail-${m.account_id}-${m.uid}` ? (
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  )}

                  {/* Unified Inbox List */}
                  <Card>
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <CardTitle className="text-sm">聚合收件箱（只读）</CardTitle>
                          <CardDescription>
                            {gmailData
                              ? `通道：${gmailData.proxy_used} · 共 ${filteredMails.length} 封`
                              : "正在连接 Gmail IMAP..."}
                          </CardDescription>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="divide-y divide-border p-0">
                      {loadingMail && !gmailData ? (
                        <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
                          <Spinner />
                          <span className="ml-2">正在拉取多账号收件箱...</span>
                        </div>
                      ) : filteredMails.length === 0 ? (
                        <div className="py-10 text-center text-xs text-muted-foreground">
                          当前筛选下暂无邮件
                        </div>
                      ) : (
                        filteredMails.map((m) => (
                          <div
                            key={`${m.account_id}-${m.uid}`}
                            className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-muted/30"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                {m.unread && (
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-full bg-blue-500"
                                    title="未读"
                                  />
                                )}
                                <Badge
                                  variant="secondary"
                                  className="gap-1 text-[10px]"
                                >
                                  <span
                                    className="h-1.5 w-1.5 rounded-full"
                                    style={{ backgroundColor: m.account_color }}
                                  />
                                  {m.account_label}
                                </Badge>
                                <span className="truncate text-xs font-semibold text-foreground">
                                  {m.subject}
                                </span>
                                {m.extracted_code && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopy(
                                        `inline-otp-${m.account_id}-${m.uid}`,
                                        m.extracted_code!,
                                        "验证码"
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                                  >
                                    {m.extracted_code}
                                    <Copy className="h-2.5 w-2.5" />
                                  </button>
                                )}
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                                <span className="truncate">{m.from}</span>
                                <span>·</span>
                                <span className="shrink-0">
                                  {formatRelativeDate(m.date_iso)}
                                </span>
                              </div>
                              {m.snippet && (
                                <p className="line-clamp-2 text-xs text-muted-foreground">
                                  {m.snippet}
                                </p>
                              )}
                            </div>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 shrink-0 text-[11px]"
                              onClick={() =>
                                handleOpenService(
                                  m.chrome_profile_dir,
                                  "https://mail.google.com/mail/u/0/#inbox"
                                )
                              }
                            >
                              打开 Gmail
                              <ExternalLink className="h-3 w-3" />
                            </Button>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </>
              )}
            </>
          )}

          {/* TAB 3: CALENDAR */}
          {tab === "calendar" && (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs text-muted-foreground">
                  {calendarData
                    ? `通道：${calendarData.proxy_used} · 展示今天起未来 14 天日程`
                    : "汇总各账号 Google Calendar 私有 iCal (.ics) 订阅"}
                </div>
                <Button
                  size="sm"
                  disabled={loadingCalendar || icsConfiguredCount === 0}
                  onClick={handleRefreshCalendar}
                >
                  {loadingCalendar ? (
                    <Spinner />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  刷新日程
                </Button>
              </div>

              {icsConfiguredCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
                    <Calendar className="h-8 w-8 text-muted-foreground" />
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold">尚未配置 Google 日历订阅链接</h3>
                      <p className="max-w-md text-xs text-muted-foreground">
                        在 Google Calendar 网页端「设置 → 整合日历」中复制「iCal 格式的私密地址」，
                        填入账号配置即可在一个视图内聚合多个账号的日程。
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setOpenGuide("ics");
                        setTab("security");
                      }}
                    >
                      查看获取方法
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                <>
                  {calendarError && (
                    <Alert variant="destructive">
                      <AlertCircle className="h-4 w-4" />
                      <AlertDescription>{calendarError}</AlertDescription>
                    </Alert>
                  )}

                  {calendarData &&
                    calendarData.statuses.some((s) => s.error) && (
                      <div className="space-y-2">
                        {calendarData.statuses
                          .filter((s) => s.error)
                          .map((s) => (
                            <Alert key={s.account_id} variant="destructive">
                              <AlertCircle className="h-4 w-4" />
                              <AlertDescription>
                                <span className="font-semibold">
                                  {s.label} ({s.email})
                                </span>
                                ：{s.error}
                              </AlertDescription>
                            </Alert>
                          ))}
                      </div>
                    )}

                  {loadingCalendar && !calendarData ? (
                    <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
                      <Spinner />
                      <span className="ml-2">正在拉取日历订阅...</span>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {(
                        [
                          ["今天", groupedCalendarEvents.today],
                          ["明天", groupedCalendarEvents.tomorrow],
                          ["未来 14 天", groupedCalendarEvents.upcoming],
                        ] as const
                      ).map(([groupTitle, list]) => (
                        <Card key={groupTitle}>
                          <CardHeader className="pb-2">
                            <CardTitle className="flex items-center justify-between text-sm">
                              <span>{groupTitle}</span>
                              <Badge variant="secondary">{list.length}</Badge>
                            </CardTitle>
                          </CardHeader>
                          <CardContent className="space-y-2">
                            {list.length === 0 ? (
                              <p className="py-3 text-center text-xs text-muted-foreground">
                                暂无日程安排
                              </p>
                            ) : (
                              list.map((ev) => (
                                <div
                                  key={`${ev.account_id}-${ev.uid}-${ev.start_iso}`}
                                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/25 px-3.5 py-2.5"
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span
                                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                                        style={{ backgroundColor: ev.account_color }}
                                      />
                                      <span className="text-xs font-semibold text-foreground">
                                        {ev.title}
                                      </span>
                                      <Badge variant="outline" className="text-[10px]">
                                        {ev.account_label}
                                      </Badge>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                                      <span className="inline-flex items-center gap-1">
                                        <Clock className="h-3 w-3" />
                                        {localDayKey(ev.start_iso)} ·{" "}
                                        {formatEventTimeRange(ev)}
                                      </span>
                                      {ev.location && (
                                        <span className="inline-flex items-center gap-1 truncate">
                                          <MapPin className="h-3 w-3" />
                                          {ev.location}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 shrink-0 text-[11px]"
                                    onClick={() =>
                                      handleOpenService(
                                        ev.chrome_profile_dir,
                                        "https://calendar.google.com"
                                      )
                                    }
                                  >
                                    打开日历
                                    <ExternalLink className="h-3 w-3" />
                                  </Button>
                                </div>
                              ))
                            )}
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* TAB 4: SYNC & SECURITY */}
          {tab === "security" && (
            <>
              {/* Google Drive local mount sync */}
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <HardDrive className="h-4 w-4 text-primary" />
                        本机 Google Drive 配置同步
                      </CardTitle>
                      <CardDescription>
                        自动识别 macOS 挂载的 Google Drive（~/Library/CloudStorage/GoogleDrive-*），用于备份或恢复 Star Box 软件清单
                      </CardDescription>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={scanningDrives}
                      onClick={refreshDrives}
                    >
                      {scanningDrives ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />}
                      重新扫描
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {drives.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                      未检测到本机挂载的 Google Drive 桌面目录。若需使用，可安装 Google Drive 桌面端并登录对应账号。
                    </div>
                  ) : (
                    drives.map((d) => {
                      const busy = syncingDrivePath === d.my_drive_path;
                      return (
                        <div
                          key={d.my_drive_path}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/35 p-3.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-sm font-medium">
                              <span>{d.email}</span>
                              <Badge
                                variant={
                                  d.starbox_profile_exists ? "success" : "secondary"
                                }
                              >
                                {d.starbox_profile_exists
                                  ? "已有云端备份"
                                  : "暂无 StarBox 备份"}
                              </Badge>
                            </div>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">
                              目录：{d.my_drive_path}/StarBox/profile.json
                              {d.starbox_profile_updated_at
                                ? ` · 更新于 ${formatRelativeDate(d.starbox_profile_updated_at)}`
                                : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy || !d.starbox_profile_exists}
                              onClick={() => handleDriveSync(d, "pull")}
                            >
                              <CloudDownload className="h-3.5 w-3.5" />
                              拉取恢复
                            </Button>
                            <Button
                              size="sm"
                              disabled={busy || !profile}
                              onClick={() => handleDriveSync(d, "push")}
                            >
                              <CloudUpload className="h-3.5 w-3.5" />
                              备份上传
                            </Button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>

              {/* Security Isolation Explanation */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Lock className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    本地加密保险箱与隐私隔离
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-xs text-muted-foreground">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    <span>
                      <strong>与软件清单完全隔离</strong>：所有 Google 账号信息均不写入{" "}
                      <code className="rounded bg-muted px-1">profile.json</code>，导出 JSON 或同步到 iCloud / Google Drive 时绝不会泄露账号密钥。
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    <span>
                      <strong>AES-256-GCM + macOS 钥匙串</strong>：2FA 密钥、应用专用密码与日历私密地址加密保存在{" "}
                      <code className="rounded bg-muted px-1">google_secrets.enc</code>（权限 0600），主密钥由 macOS 钥匙串托管，仅在 Rust 后端解密运算，不直接暴露给前端页面。
                    </span>
                  </div>
                </CardContent>
              </Card>

              {/* Setup Guides */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">开箱即用配置指南</CardTitle>
                  <CardDescription>
                    全程采用标准协议，无需申请 Google Cloud OAuth 审核，永久有效不过期
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {(
                    [
                      {
                        id: "imap" as const,
                        title: "1. 获取 Gmail 16 位应用专用密码（用于收件箱与验证码提取）",
                        steps: [
                          "打开 myaccount.google.com/security，确保已开启「两步验证」。",
                          "在安全设置顶部搜索栏搜索「应用专用密码」(App passwords)。",
                          "输入名称（如 Star Box），点击创建，复制生成的 16 位密码。",
                          "粘贴到对应账号编辑页的「Gmail 应用专用密码」并点击「测试连接」即可（请同时确认 Gmail 网页设置中已启用 IMAP）。",
                        ],
                      },
                      {
                        id: "ics" as const,
                        title: "2. 获取 Google Calendar 私密 iCal 链接（用于多账号日程聚合）",
                        steps: [
                          "打开 calendar.google.com，点击右上角齿轮进入「设置」。",
                          "在左侧「我的日历设置」选中你要聚合的日历（通常是你的姓名主日历）。",
                          "向下滚动到「整合日历」，复制「iCal 格式的私密地址」(Secret address in iCal format)。",
                          "粘贴到账号编辑页的「日历 .ics 链接」，Star Box 会通过代理自动拉取未来 14 天日程。",
                        ],
                      },
                      {
                        id: "totp" as const,
                        title: "3. 导入本地 2FA（TOTP）动态验证码",
                        steps: [
                          "在 Google 两步验证「身份验证器应用」或其它支持 2FA 的页面，选择「无法扫描二维码」查看 Setup Key（Base32 字符串）。",
                          "也可直接粘贴从其它验证器导出的 otpauth://totp/... 链接。",
                          "保存后，账号卡片上会实时展示 6 位动态验证码与 30 秒倒计时。",
                        ],
                      },
                    ] as const
                  ).map((g) => {
                    const isOpen = openGuide === g.id;
                    return (
                      <div
                        key={g.id}
                        className="rounded-lg border border-border bg-muted/20"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpenGuide((curr) => (curr === g.id ? null : g.id))
                          }
                          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-foreground cursor-pointer"
                        >
                          <span>{g.title}</span>
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-muted-foreground" />
                          )}
                        </button>
                        {isOpen && (
                          <ol className="list-decimal space-y-1 border-t border-border px-7 py-3 text-xs text-muted-foreground">
                            {g.steps.map((s) => (
                              <li key={s}>{s}</li>
                            ))}
                          </ol>
                        )}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>

      {/* Add / Edit Account Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <Card className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden shadow-2xl">
            <CardHeader className="flex flex-row items-center justify-between border-b border-border py-3.5">
              <div>
                <CardTitle className="text-base">
                  {form.id ? "编辑 Google 账号" : "添加 Google 账号"}
                </CardTitle>
                <CardDescription>
                  敏感凭据会加密存入本地保险箱，主密钥由 macOS 钥匙串托管
                </CardDescription>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {formError && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}

              {/* Chrome Profile Binding */}
              <div className="space-y-1.5">
                <label className="font-medium text-foreground">
                  绑定本机 Chrome 个人资料（可选，实现一键隔离窗口直达）
                </label>
                <select
                  value={form.chromeProfileDir}
                  onChange={(e) => handleSelectChromeProfileInForm(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground"
                >
                  <option value="">不绑定（使用系统默认浏览器打开）</option>
                  {chromeProfiles.map((cp) => (
                    <option key={cp.profile_dir} value={cp.profile_dir}>
                      {cp.name}
                      {cp.email ? ` (${cp.email})` : ""} — [{cp.profile_dir}]
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="font-medium text-foreground">Google 邮箱 *</label>
                  <Input
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="example@gmail.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="font-medium text-foreground">账号别名</label>
                  <Input
                    value={form.label}
                    onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
                    placeholder="如：主力工作号"
                  />
                </div>
              </div>

              {/* Tags + Colors */}
              <div className="space-y-1.5">
                <label className="font-medium text-foreground">用途标签</label>
                <Input
                  value={form.tagsText}
                  onChange={(e) => setForm((f) => ({ ...f, tagsText: e.target.value }))}
                  placeholder="多个标签用逗号分隔，如：主号, AI"
                />
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {PRESET_TAGS.map((tag) => {
                    const active = form.tagsText
                      .split(/[,，]/)
                      .map((s) => s.trim())
                      .includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleTogglePresetTag(tag)}
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[11px] cursor-pointer",
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border text-muted-foreground hover:text-foreground"
                        )}
                      >
                        + {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-medium text-foreground">卡片标识色</label>
                <div className="flex items-center gap-2">
                  {PRESET_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, color: c }))}
                      className={cn(
                        "h-6 w-6 rounded-full border-2 transition-transform cursor-pointer",
                        form.color === c
                          ? "scale-110 border-foreground"
                          : "border-transparent"
                      )}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              {/* Ledger metadata */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="font-medium text-foreground">辅助邮箱（可选）</label>
                  <Input
                    value={form.recoveryEmail}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, recoveryEmail: e.target.value }))
                    }
                    placeholder="recovery@example.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="font-medium text-foreground">订阅记录（可选）</label>
                  <Input
                    value={form.subscriptionNote}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, subscriptionNote: e.target.value }))
                    }
                    placeholder="如：Google One 2TB / Gemini Advanced"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-medium text-foreground">备注（可选）</label>
                <Input
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="用途说明或地区信息"
                />
              </div>

              {/* Custom quick links */}
              <div className="space-y-2 rounded-lg border border-border bg-muted/25 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-foreground">自定义快捷入口</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[11px]"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        customLinks: [
                          ...f.customLinks,
                          { id: String(Date.now()), label: "", url: "https://" },
                        ],
                      }))
                    }
                  >
                    <Plus className="h-3 w-3" />
                    新增入口
                  </Button>
                </div>
                {form.customLinks.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    已内置 Gmail / Drive / Calendar / Gemini / AI Studio / Cloud，可按需追加自定义网页
                  </p>
                ) : (
                  <div className="space-y-2">
                    {form.customLinks.map((link, idx) => (
                      <div key={link.id} className="flex items-center gap-2">
                        <Input
                          value={link.label}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              customLinks: f.customLinks.map((item, i) =>
                                i === idx ? { ...item, label: e.target.value } : item
                              ),
                            }))
                          }
                          placeholder="名称"
                          className="h-8 w-28"
                        />
                        <Input
                          value={link.url}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              customLinks: f.customLinks.map((item, i) =>
                                i === idx ? { ...item, url: e.target.value } : item
                              ),
                            }))
                          }
                          placeholder="https://..."
                          className="h-8 flex-1"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-8 w-8 p-0"
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              customLinks: f.customLinks.filter((_, i) => i !== idx),
                            }))
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Encrypted Vault Section */}
              <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3.5">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>加密凭据（AES-256-GCM 本地保险箱 · 不导出不上传）</span>
                </div>

                {/* 2FA TOTP */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">2FA TOTP 密钥 / otpauth:// 链接</span>
                    {form.hasTotp && !form.clearTotp && (
                      <div className="flex items-center gap-2">
                        <Badge variant="success" className="text-[10px]">
                          已配置
                        </Badge>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((f) => ({ ...f, clearTotp: true, totpInput: "" }))
                          }
                          className="text-[11px] text-destructive hover:underline cursor-pointer"
                        >
                          清除
                        </button>
                      </div>
                    )}
                    {form.clearTotp && (
                      <span className="text-[11px] text-amber-600">保存后将清除原 2FA</span>
                    )}
                  </div>
                  <Input
                    type="password"
                    value={form.totpInput}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        totpInput: e.target.value,
                        clearTotp: false,
                      }))
                    }
                    placeholder={
                      form.hasTotp && !form.clearTotp
                        ? "已加密保存（留空保持不变，或输入新密钥覆盖）"
                        : "粘贴 Base32 密钥或 otpauth://totp/... 链接"
                    }
                  />
                </div>

                {/* Gmail App Password */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">Gmail 16 位应用专用密码（只读 IMAP）</span>
                    {form.hasImapPassword && !form.clearImapPassword && (
                      <div className="flex items-center gap-2">
                        <Badge variant="success" className="text-[10px]">
                          已配置
                        </Badge>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              clearImapPassword: true,
                              imapAppPassword: "",
                            }))
                          }
                          className="text-[11px] text-destructive hover:underline cursor-pointer"
                        >
                          清除
                        </button>
                      </div>
                    )}
                    {form.clearImapPassword && (
                      <span className="text-[11px] text-amber-600">保存后将清除应用密码</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      type="password"
                      value={form.imapAppPassword}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          imapAppPassword: e.target.value,
                          clearImapPassword: false,
                        }))
                      }
                      placeholder={
                        form.hasImapPassword && !form.clearImapPassword
                          ? "已加密保存（留空保持不变）"
                          : "如 abcd efgh ijkl mnop"
                      }
                      className="flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={
                        testingImap ||
                        (!form.imapAppPassword.trim() &&
                          !(form.id && form.hasImapPassword && !form.clearImapPassword))
                      }
                      onClick={handleTestImapInForm}
                    >
                      {testingImap ? <Spinner /> : "测试连接"}
                    </Button>
                  </div>
                  {imapTestNotice && (
                    <div
                      className={cn(
                        "text-[11px]",
                        imapTestNotice.ok
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-destructive"
                      )}
                    >
                      {imapTestNotice.text}
                    </div>
                  )}
                </div>

                {/* Calendar ICS URL */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">Google Calendar 私有 .ics 订阅链接</span>
                    {form.hasCalendarIcs && !form.clearCalendarIcs && (
                      <div className="flex items-center gap-2">
                        <Badge variant="success" className="text-[10px]">
                          已配置
                        </Badge>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              clearCalendarIcs: true,
                              calendarIcsUrl: "",
                            }))
                          }
                          className="text-[11px] text-destructive hover:underline cursor-pointer"
                        >
                          清除
                        </button>
                      </div>
                    )}
                    {form.clearCalendarIcs && (
                      <span className="text-[11px] text-amber-600">保存后将清除日历订阅</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      type="password"
                      value={form.calendarIcsUrl}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          calendarIcsUrl: e.target.value,
                          clearCalendarIcs: false,
                        }))
                      }
                      placeholder={
                        form.hasCalendarIcs && !form.clearCalendarIcs
                          ? "已加密保存（留空保持不变）"
                          : "https://calendar.google.com/calendar/ical/.../basic.ics"
                      }
                      className="flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={
                        testingIcs ||
                        (!form.calendarIcsUrl.trim() &&
                          !(form.id && form.hasCalendarIcs && !form.clearCalendarIcs))
                      }
                      onClick={handleTestIcsInForm}
                    >
                      {testingIcs ? <Spinner /> : "测试订阅"}
                    </Button>
                  </div>
                  {icsTestNotice && (
                    <div
                      className={cn(
                        "text-[11px]",
                        icsTestNotice.ok
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-destructive"
                      )}
                    >
                      {icsTestNotice.text}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setModalOpen(false)}
              >
                取消
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={savingForm}
                onClick={handleSaveForm}
              >
                {savingForm && <Spinner />}
                保存账号
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
