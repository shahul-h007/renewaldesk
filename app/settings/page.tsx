'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRenewalDesk } from '@/lib/store';
import { useAuth } from '@/lib/auth-context';
import { Modal } from '@/components/ui/Modal';
import { useTutorial } from '@/components/TutorialContext';
import { TUTORIAL_LESSONS } from '@/lib/tutorial-content';
import { AppShell } from '@/components/AppShell';
import { Tabs, TabItem } from '@/components/ui/Tabs';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';
import {
  Building2,
  Save,
  Check,
  RotateCcw,
  ShieldCheck,
  Cloud,
  Database,
  AlertCircle,
  Wrench,
  MessageSquare,
  CreditCard,
  HelpCircle,
  Upload,
  ArrowRight,
  ExternalLink,
  ChevronRight,
  Sparkles,
  Phone,
  RefreshCw,
  Play,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Users,
  UserPlus,
  UserX,
  UserCheck,
  Mail,
  Send,
  Shield,
  Activity,
  Clock,
  MoreHorizontal,
  Edit3,
  Search,
  Filter,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Eye,
} from 'lucide-react';
import { BUSINESS_TYPE_OPTIONS, getCanonicalCategoryLabel } from '@/lib/catalog-presets';

type SettingsTab = 'PROFILE' | 'SERVICES' | 'TEMPLATES' | 'BILLING' | 'TEAM' | 'ACTIVITY' | 'HELP';

export default function SettingsPage() {
  const {
    business,
    updateBusiness,
    resetDemoData,
    isDatabaseMode,
    isLoadingDb,
    isLoaded,
    catalog,
    customers,
  } = useRenewalDesk();
  const { user, isConfigured, isLoading: isAuthLoading, signOut } = useAuth();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<SettingsTab>('PROFILE');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const toast = useToast();
  const { state: tutorialState, resume: resumeTutorial, redo: redoTutorial } = useTutorial();
  const [isRedoModalOpen, setIsRedoModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Form State
  const [name, setName] = useState(business.name);
  const [phone, setPhone] = useState(business.phone);
  const [email, setEmail] = useState(business.email || '');
  const [city, setCity] = useState(business.city);
  const [industry, setIndustry] = useState(() => getCanonicalCategoryLabel(business.industry));
  const [interval, setInterval] = useState(business.defaultIntervalMonths);
  const [saved, setSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Team Management State
  const [teamMembers, setTeamMembers] = useState<Array<{
    id: string;
    user_id: string;
    email: string;
    full_name: string | null;
    role: 'owner' | 'manager' | 'staff';
    created_at: string;
  }>>([]);
  const [callerRole, setCallerRole] = useState<'owner' | 'manager' | 'staff' | null>(null);
  const [isLoadingTeam, setIsLoadingTeam] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'manager' | 'staff'>('staff');
  const [isInviting, setIsInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState(false);

  // Activity Log State
  const [activities, setActivities] = useState<Array<{
    id: string;
    action_type: string;
    description: string;
    created_at: string;
    user_email: string | null;
    customer_name: string | null;
  }>>([]);
  const [isLoadingActivity, setIsLoadingActivity] = useState(false);
  const [activityPage, setActivityPage] = useState(1);
  const [activityFilter, setActivityFilter] = useState<string>('all');
  const [activitySearch, setActivitySearch] = useState('');
  const ACTIVITY_PAGE_SIZE = 25;

  React.useEffect(() => {
    if (business.name) {
      setName(business.name);
      setPhone(business.phone);
      setEmail(business.email || '');
      setCity(business.city);
      setIndustry(getCanonicalCategoryLabel(business.industry));
      setInterval(business.defaultIntervalMonths);
    }
  }, [business]);

  // Fetch Team Members via secured server API route
  const fetchTeamMembers = React.useCallback(async () => {
    if (!isConfigured || !business?.id) return;
    setIsLoadingTeam(true);
    try {
      const res = await fetch(`/api/team?businessId=${encodeURIComponent(business.id)}`);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to load team members');
      }
      setTeamMembers(json.members || []);
      setCallerRole(json.callerRole || null);
    } catch (err: any) {
      console.error('Failed to fetch team members:', err);
      toast.error('Failed to load team members');
    } finally {
      setIsLoadingTeam(false);
    }
  }, [business?.id, isConfigured, toast]);

  // Fetch Activity Log via secured server API route
  const fetchActivities = React.useCallback(
    async (page = 1, filterOverride?: string, searchOverride?: string) => {
      if (!isConfigured || !business?.id) return;
      setIsLoadingActivity(true);
      try {
        const params = new URLSearchParams({
          businessId: business.id,
          actionType: filterOverride ?? activityFilter,
          search: (searchOverride ?? activitySearch).trim(),
          page: String(page),
        });
        const res = await fetch(`/api/activities?${params.toString()}`);
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || 'Failed to load activity log');
        }
        const acts = json.activities || [];
        if (page === 1) {
          setActivities(acts);
        } else {
          setActivities((prev) => [...prev, ...acts]);
        }
      } catch (err: any) {
        console.error('Failed to fetch activities:', err);
        toast.error('Failed to load activity log');
      } finally {
        setIsLoadingActivity(false);
      }
    },
    [business?.id, isConfigured, activityFilter, activitySearch, toast]
  );

  // Load team members when business changes
  React.useEffect(() => {
    if (business?.id && isConfigured) {
      fetchTeamMembers();
    }
  }, [business?.id, isConfigured, fetchTeamMembers]);

  // Load activities when Activity tab is activated
  React.useEffect(() => {
    if (activeTab === 'ACTIVITY' && business?.id && isConfigured) {
      setActivityPage(1);
      fetchActivities(1);
    }
  }, [activeTab, business?.id, isConfigured, fetchActivities]);

  const isDev = process.env.NODE_ENV === 'development';
  const isCloudLoading = isConfigured && (isAuthLoading || !isLoaded);

  if (isCloudLoading) {
    return (
      <AppShell
        title="Settings & Workspace Hub"
        subtitle="Manage shop profile, service catalog, templates, and subscription."
      >
        <div className="max-w-4xl space-y-6 animate-pulse">
          <div className="h-12 w-full max-w-sm bg-gray-200 rounded-xl" />
          <div className="h-96 bg-white rounded-2xl border border-gray-200 p-6 sm:p-8 space-y-4" />
        </div>
      </AppShell>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveError(null);
    try {
      const canonicalIndustry = getCanonicalCategoryLabel(industry);
      await updateBusiness({
        ...business,
        name,
        phone,
        email,
        city,
        industry: canonicalIndustry,
        defaultIntervalMonths: Number(interval),
      });
      setIndustry(canonicalIndustry);
      setSaved(true);
      toast.success('Shop profile saved successfully!');
      setTimeout(() => setSaved(false), 2500);
    } catch (err: any) {
      console.error('Failed to update business settings:', err);
      setSaveError(err?.message || 'Failed to save settings. Please try again.');
      toast.error(err?.message || 'Failed to save settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteWorkspace = async () => {
    if (!business.name || deleteConfirmText.trim().toLowerCase() !== business.name.trim().toLowerCase()) {
      setDeleteError(`Please type "${business.name}" exactly to confirm.`);
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);

    try {
      if (isDatabaseMode && business.id) {
        const res = await fetch('/api/business/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            businessId: business.id,
            businessNameConfirmation: deleteConfirmText.trim(),
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to delete workspace.');
        }
      }

      toast.success('Workspace and all data permanently erased.');
      setIsDeleteModalOpen(false);
      resetDemoData();
      if (signOut) {
        await signOut();
      }
      router.push('/login?message=workspace_deleted');
    } catch (err: any) {
      console.error('Workspace deletion error:', err);
      setDeleteError(err.message || 'An unexpected error occurred while deleting.');
      toast.error(err.message || 'Failed to delete workspace.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Team Management Handlers (server-enforced owner authorization)
  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !business?.id) return;
    setIsInviting(true);
    setInviteError(null);
    setInviteSuccess(false);
    try {
      const res = await fetch('/api/team/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessId: business.id,
          email: inviteEmail.trim(),
          role: inviteRole,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to send invitation');
      }

      setInviteSuccess(true);
      setInviteEmail('');
      toast.success(`Invitation sent to ${inviteEmail.trim()} as ${inviteRole}`);
      fetchTeamMembers();
    } catch (err: any) {
      console.error('Failed to invite member:', err);
      setInviteError(err.message || 'Failed to send invitation');
      toast.error(err.message || 'Failed to send invitation');
    } finally {
      setIsInviting(false);
    }
  };

  const handleChangeRole = async (memberId: string, newRole: 'owner' | 'manager' | 'staff') => {
    if (!business?.id) return;
    try {
      const res = await fetch(`/api/team/${encodeURIComponent(memberId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessId: business.id,
          role: newRole,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to update role');
      }
      toast.success('Role updated successfully');
      fetchTeamMembers();
    } catch (err: any) {
      console.error('Failed to change role:', err);
      toast.error(err.message || 'Failed to update role');
    }
  };

  const handleRemoveMember = async (memberId: string, memberEmail: string) => {
    if (!business?.id) return;
    if (!confirm(`Remove ${memberEmail || 'this member'} from this workspace? This cannot be undone.`)) return;
    try {
      const res = await fetch(`/api/team/${encodeURIComponent(memberId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessId: business.id }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to remove member');
      }
      toast.success(`${memberEmail || 'Member'} removed from workspace`);
      fetchTeamMembers();
    } catch (err: any) {
      console.error('Failed to remove member:', err);
      toast.error(err.message || 'Failed to remove member');
    }
  };

  // Activity Log Handlers
  const handleLoadMoreActivities = () => {
    const nextPage = activityPage + 1;
    setActivityPage(nextPage);
    fetchActivities(nextPage);
  };

  const handleActivityFilterChange = (filter: string) => {
    setActivityFilter(filter);
    setActivityPage(1);
    fetchActivities(1, filter, activitySearch);
  };

  const handleActivitySearch = (search: string) => {
    setActivitySearch(search);
    setActivityPage(1);
    fetchActivities(1, activityFilter, search);
  };

  const getRoleBadgeVariant = (role: string) => {
    switch (role) {
      case 'owner': return 'purple';
      case 'manager': return 'primary';
      case 'staff': return 'neutral';
      default: return 'neutral';
    }
  };

  const getActionTypeLabel = (type: string) => {
    const labels: Record<string, string> = {
      CUSTOMER_CREATED: 'Customer Added',
      CUSTOMER_UPDATED: 'Customer Updated',
      CUSTOMER_ARCHIVED: 'Customer Archived',
      CUSTOMER_REACTIVATED: 'Customer Reactivated',
      CUSTOMER_DELETED: 'Customer Deleted',
      SERVICE_COMPLETED: 'Service Completed',
      SERVICE_SCHEDULED: 'Service Scheduled',
      REMINDER_SENT: 'Reminder Sent',
      REMINDER_BOOKED: 'Appointment Booked',
      TEMPLATE_CREATED: 'Template Created',
      TEMPLATE_UPDATED: 'Template Updated',
      TEMPLATE_DELETED: 'Template Deleted',
      SETTINGS_UPDATED: 'Settings Updated',
      MEMBER_INVITED: 'Member Invited',
      MEMBER_ROLE_CHANGED: 'Role Changed',
      MEMBER_REMOVED: 'Member Removed',
      CSV_IMPORTED: 'CSV Imported',
      SUBSCRIPTION_STARTED: 'Subscription Started',
      SUBSCRIPTION_CANCELLED: 'Subscription Cancelled',
      PAYMENT_RECEIVED: 'Payment Received',
      WORKSPACE_DELETED: 'Workspace Deleted',
    };
    return labels[type] || type.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (l) => l.toUpperCase());
  };

  const formatActivityDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  const tabs: TabItem[] = [
    { id: 'PROFILE', label: 'Shop Profile', icon: Building2 },
    { id: 'SERVICES', label: 'Services', count: catalog.length, icon: Wrench },
    { id: 'TEMPLATES', label: 'Templates', icon: MessageSquare },
    { id: 'BILLING', label: 'Billing', icon: CreditCard },
    { id: 'TEAM', label: 'Team', icon: Users },
    { id: 'ACTIVITY', label: 'Activity Log', icon: Activity },
    { id: 'HELP', label: 'Help & Tutorial', icon: HelpCircle },
  ];

  return (
    <AppShell
      title="Settings & Workspace Hub"
      subtitle="Manage your shop profile, service catalog, WhatsApp templates, and billing."
    >
      <div className="max-w-4xl space-y-6">
        {/* Settings Navigation Tabs */}
        <div className="bg-white p-2 rounded-2xl border border-gray-200/80 shadow-2xs">
          <Tabs
            tabs={tabs}
            activeTab={activeTab}
            onChange={(id) => setActiveTab(id as SettingsTab)}
            variant="pill"
          />
        </div>

        {/* ============================================================== */}
        {/* TAB 1: SHOP PROFILE */}
        {/* ============================================================== */}
        {activeTab === 'PROFILE' && (
          <div className="space-y-6">
            <form data-tutorial="settings-profile-tab" onSubmit={handleSave} className="bg-white rounded-2xl border border-gray-200/80 p-5 sm:p-8 space-y-6 shadow-2xs">
            <div>
              <h2 className="text-base font-bold text-gray-900">Business Profile</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                These business details are automatically included in outgoing WhatsApp renewal messages and client invoices.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
              <Input
                label="Business Name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Royal Enfield Service Hub"
              />

              <Input
                label="WhatsApp Phone Number"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 9846011222"
                helperText="Indian 10-digit number for customer replies."
              />

              <Input
                label="Business Email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. info@yourbusiness.com"
                helperText="Used for invoices and email notifications."
              />

              <Input
                label="City / Locality"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Kochi, Ernakulam"
              />

              <div>
                <Select
                  label="Industry Vertical"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  disabled={isSaving}
                  helperText="Defines your default service catalog presets and WhatsApp message tones."
                >
                  {BUSINESS_TYPE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <Input
                  label="Default Interval (Months)"
                  type="number"
                  min="1"
                  max="36"
                  value={interval}
                  onChange={(e) => setInterval(Number(e.target.value))}
                  helperText="Standard recurring follow-up cycle for new appliances."
                />
              </div>
            </div>

            <div className="pt-4 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                {saved && (
                  <span className="text-xs text-emerald-600 font-semibold flex items-center gap-1.5">
                    <Check className="w-4 h-4 text-emerald-600" />
                    Business profile updated successfully!
                  </span>
                )}
                {saveError && (
                  <span className="text-xs text-red-600 font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-red-600" />
                    {saveError}
                  </span>
                )}
              </div>

              <Button
                type="submit"
                variant="primary"
                size="md"
                isLoading={isSaving}
                leftIcon={Save}
                className="w-full sm:w-auto"
              >
                {saved ? 'Saved' : 'Save Changes'}
              </Button>
            </div>
          </form>

          {/* Danger Zone: Workspace Deletion & DPDP Act Data Erasure */}
          <div className="pt-6 border-t border-red-100">
            <Card className="border-red-200 bg-red-50/20">
              <CardHeader>
                <div className="flex items-center gap-2 text-red-700">
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                  <CardTitle className="text-red-950 text-base">Danger Zone: Workspace Deletion &amp; Data Erasure</CardTitle>
                </div>
                <CardDescription className="text-red-800/80">
                  Permanently delete this workspace and all associated customer, equipment, service, reminder, and billing records in compliance with India&apos;s Digital Personal Data Protection (DPDP) Act, 2023. This action is irreversible.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-gray-600">
                <p>
                  Deleting your workspace will immediately cascade and permanently erase all registered customers, assets, past service histories, custom WhatsApp templates, and billing transactions.
                </p>
              </CardContent>
              <CardFooter className="bg-red-50/60 border-t border-red-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <span className="text-xs text-red-800 font-medium">
                  Workspace owner action. Requires exact shop name confirmation.
                </span>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setDeleteConfirmText('');
                    setDeleteError(null);
                    setIsDeleteModalOpen(true);
                  }}
                  leftIcon={<Trash2 className="w-4 h-4" />}
                >
                  Delete Workspace &amp; All Data
                </Button>
              </CardFooter>
            </Card>
          </div>
        </div>
        )}

        {/* ============================================================== */}
        {/* TAB 2: SERVICES & CATALOG */}
        {/* ============================================================== */}
        {activeTab === 'SERVICES' && (
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>Service Catalog & Pricing</CardTitle>
                    <CardDescription>
                      Configure recurrence schedules, intervals, and typical service charges for your industry.
                    </CardDescription>
                  </div>
                  <Badge variant="primary">{catalog.length} Services</Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="divide-y divide-gray-100">
                  {catalog.slice(0, 4).map((item) => (
                    <div key={item.id} className="py-3 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-bold text-gray-900">{item.name}</p>
                        <p className="text-gray-500">Every {item.intervalValue} {item.intervalUnit.toLowerCase()}</p>
                      </div>
                      <span className="font-extrabold text-gray-800">
                        {business.currency}{item.typicalPrice}
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
              <CardFooter className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-gray-50/50">
                <p className="text-xs text-gray-500">
                  Add custom services, edit prices, or adjust reminder intervals.
                </p>
                <Link href="/services" className="w-full sm:w-auto">
                  <Button variant="primary" size="md" rightIcon={ArrowRight} className="w-full sm:w-auto">
                    Manage Full Service Catalog
                  </Button>
                </Link>
              </CardFooter>
            </Card>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 3: TEMPLATES */}
        {/* ============================================================== */}
        {activeTab === 'TEMPLATES' && (
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>WhatsApp Message Templates</CardTitle>
                    <CardDescription>
                      Customize the 5 customer lifecycle messages and generate tailored templates with AI.
                    </CardDescription>
                  </div>
                  <Badge variant="whatsapp">wa.me Ready</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs text-gray-600">
                <p>
                  RenewalDesk includes 5 ready-to-use message triggers:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                    <p className="font-bold text-gray-900">1. Due Today Reminder</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">Polite reminder for scheduled service renewal.</p>
                  </div>
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                    <p className="font-bold text-gray-900">2. 7-Day Overdue</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">Gentle nudge to prevent appliance breakdown.</p>
                  </div>
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                    <p className="font-bold text-gray-900">3. 30-Day Critical Overdue</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">Urgent recall highlighting safety and efficiency.</p>
                  </div>
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                    <p className="font-bold text-gray-900">4. Booking Confirmed</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">Confirmation text with scheduled visit time.</p>
                  </div>
                </div>
              </CardContent>
              <CardFooter className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-gray-50/50">
                <p className="text-xs text-gray-500">
                  Supports Malayalam, English, and client placeholders like {'{customer_name}'}.
                </p>
                <Link href="/templates" className="w-full sm:w-auto">
                  <Button variant="primary" size="md" rightIcon={ArrowRight} className="w-full sm:w-auto">
                    Open Template Editor & AI Prompts
                  </Button>
                </Link>
              </CardFooter>
            </Card>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 4: BILLING & PLANS */}
        {/* ============================================================== */}
        {activeTab === 'BILLING' && (
          <div className="space-y-4">
            <Card data-tutorial="settings-billing-tab">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <CardTitle>Subscription & Workspace Capacity</CardTitle>
                    <CardDescription>
                      Manage your plan, check active customer limits, or activate founding lifetime access.
                    </CardDescription>
                  </div>
                  <Badge variant="purple" className="shrink-0">Razorpay Secure</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-100">
                    <span className="text-gray-400 font-medium block mb-1">Active Customers</span>
                    <span className="text-lg font-bold text-gray-900">{customers.length}</span>
                  </div>
                  <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-100">
                    <span className="text-gray-400 font-medium block mb-1">Free Trial</span>
                    <span className="text-lg font-bold text-emerald-700">14 Days Free</span>
                  </div>
                  <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-100">
                    <span className="text-gray-400 font-medium block mb-1">Payments Engine</span>
                    <span className="text-lg font-bold text-gray-900">UPI / Cards / Netbanking</span>
                  </div>
                </div>
              </CardContent>
              <CardFooter className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-gray-50/50">
                <p className="text-xs text-gray-500">
                  Upgrade anytime or review past billing receipts.
                </p>
                <Link href="/billing" className="w-full sm:w-auto">
                  <Button variant="primary" size="md" rightIcon={ArrowRight} className="w-full sm:w-auto">
                    View Plans & Upgrade
                  </Button>
                </Link>
              </CardFooter>
            </Card>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 5: TEAM MANAGEMENT */}
        {/* ============================================================== */}
        {activeTab === 'TEAM' && (
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>Team Members</CardTitle>
                    <CardDescription>
                      Invite colleagues to collaborate on customer renewals. Assign roles to control access.
                    </CardDescription>
                  </div>
                  <Badge variant="purple">{teamMembers.length} Members</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Invite Member Form (Owners only) */}
                {callerRole === 'owner' ? (
                <div className="p-4 bg-blue-50/50 rounded-xl border border-blue-100">
                  <h4 className="font-bold text-sm text-blue-900 mb-3 flex items-center gap-2">
                    <UserPlus className="w-4 h-4" />
                    Invite New Team Member
                  </h4>
                  <form onSubmit={handleInviteMember} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Email Address</label>
                        <Input
                          type="email"
                          required
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          placeholder="colleague@company.com"
                          disabled={isInviting}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Role</label>
                        <Select
                          value={inviteRole}
                          onChange={(e) => setInviteRole(e.target.value as 'manager' | 'staff')}
                          disabled={isInviting}
                        >
                          <option value="staff">Staff (View & Update Customers)</option>
                          <option value="manager">Manager (Full Operations Access)</option>
                        </Select>
                      </div>
                      <div className="flex items-end">
                        <Button
                          type="submit"
                          variant="primary"
                          size="sm"
                          isLoading={isInviting}
                          leftIcon={<Send className="w-3.5 h-3.5" />}
                          className="w-full"
                        >
                          {isInviting ? 'Sending...' : 'Send Invitation'}
                        </Button>
                      </div>
                    </div>
                    {inviteError && (
                      <div className="p-2 rounded-lg bg-red-50 text-red-700 text-xs flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                        <span>{inviteError}</span>
                      </div>
                    )}
                    {inviteSuccess && (
                      <div className="p-2 rounded-lg bg-emerald-50 text-emerald-700 text-xs flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>Invitation sent successfully! Check the recipient&apos;s email.</span>
                      </div>
                    )}
                  </form>
                </div>
                ) : (
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs text-gray-600 flex items-center gap-2">
                    <Shield className="w-4 h-4 text-gray-500 shrink-0" />
                    <span>Only workspace owners can invite, remove, or change roles for team members.</span>
                  </div>
                )}

                {/* Role Legend */}
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge variant="purple"><span className="flex items-center gap-1"><Shield className="w-3 h-3"/> Owner</span></Badge>
                  <Badge variant="primary"><span className="flex items-center gap-1"><ShieldCheck className="w-3 h-3"/> Manager</span></Badge>
                  <Badge variant="neutral"><span className="flex items-center gap-1"><UserCheck className="w-3 h-3"/> Staff</span></Badge>
                </div>

                {/* Members List */}
                <div className="space-y-2">
                  {isLoadingTeam ? (
                    <div className="space-y-2">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-14 bg-gray-100 rounded-xl animate-pulse" />
                      ))}
                    </div>
                  ) : teamMembers.length === 0 ? (
                    <div className="text-center py-8 text-gray-500 text-sm">
                      <Users className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                      <p>No team members yet. Invite your first colleague above.</p>
                    </div>
                  ) : (
                    teamMembers.map((member) => (
                      <div
                        key={member.id}
                        className="flex items-center justify-between p-3 bg-white rounded-xl border border-gray-100 hover:border-gray-200 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-blue-100 flex items-center justify-center flex-shrink-0">
                            <span className="text-sm font-bold text-blue-700">
                              {(member.full_name?.[0] || member.email?.[0] || 'U').toUpperCase()}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-900 truncate">
                              {member.full_name || 'Unnamed User'}
                            </p>
                            <p className="text-xs text-gray-500 truncate">{member.email || 'Team member'}</p>
                            <p className="text-[11px] text-gray-400">
                              Added: {new Date(member.created_at).toLocaleDateString('en-IN')}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge variant={getRoleBadgeVariant(member.role)} className="text-[10px]">
                            {member.role.charAt(0).toUpperCase() + member.role.slice(1)}
                          </Badge>
                          {callerRole === 'owner' && member.role !== 'owner' && member.user_id !== user?.id && (
                            <div className="relative">
                              <Select
                                value={member.role}
                                onChange={(e) => handleChangeRole(member.id, e.target.value as 'manager' | 'staff')}
                                className="w-auto min-w-[120px] text-xs"
                              >
                                <option value="staff">Staff</option>
                                <option value="manager">Manager</option>
                              </Select>
                            </div>
                          )}
                          {callerRole === 'owner' && member.role !== 'owner' && member.user_id !== user?.id && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRemoveMember(member.id, member.email)}
                              className="text-red-600 hover:bg-red-50"
                              aria-label={`Remove ${member.email || 'member'}`}
                            >
                              <UserX className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {member.user_id === user?.id && (
                            <Badge variant="neutral" className="text-[10px]">You</Badge>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Role Permissions Info */}
                <div className="pt-4 border-t border-gray-100">
                  <h5 className="font-semibold text-xs text-gray-700 mb-2">Role Permissions</h5>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px] text-gray-600">
                    <div className="p-3 bg-purple-50/50 rounded-xl border border-purple-100">
                      <p className="font-bold text-purple-900 mb-1">Owner</p>
                      <ul className="space-y-0.5 list-disc list-inside">
                        <li>Full workspace access</li>
                        <li>Invite/remove members</li>
                        <li>Change member roles</li>
                        <li>Manage billing & subscription</li>
                        <li>Delete workspace (DPDP)</li>
                      </ul>
                    </div>
                    <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-100">
                      <p className="font-bold text-blue-900 mb-1">Manager</p>
                      <ul className="space-y-0.5 list-disc list-inside">
                        <li>Full customer & service access</li>
                        <li>Manage templates & settings</li>
                        <li>View billing & analytics</li>
                        <li>Cannot invite or remove members</li>
                        <li>Cannot delete workspace</li>
                      </ul>
                    </div>
                    <div className="p-3 bg-gray-50/50 rounded-xl border border-gray-100">
                      <p className="font-bold text-gray-900 mb-1">Staff</p>
                      <ul className="space-y-0.5 list-disc list-inside">
                        <li>View & update customers</li>
                        <li>Send WhatsApp reminders</li>
                        <li>Mark services complete</li>
                        <li>View assigned schedules</li>
                        <li>Cannot invite members</li>
                      </ul>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 6: ACTIVITY LOG */}
        {/* ============================================================== */}
        {activeTab === 'ACTIVITY' && (
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <CardTitle>Activity Log</CardTitle>
                    <CardDescription>
                      Complete audit trail of all workspace actions for compliance and troubleshooting.
                    </CardDescription>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
                    <div className="relative flex-1">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                      <Input
                        type="text"
                        placeholder="Search activities..."
                        value={activitySearch}
                        onChange={(e) => handleActivitySearch(e.target.value)}
                        className="pl-9 text-xs"
                      />
                    </div>
                    <Select
                      value={activityFilter}
                      onChange={(e) => handleActivityFilterChange(e.target.value)}
                      className="w-full sm:w-40 text-xs"
                    >
                      <option value="all">All Actions</option>
                      <option value="CUSTOMER_CREATED">Customer Added</option>
                      <option value="CUSTOMER_UPDATED">Customer Updated</option>
                      <option value="CUSTOMER_ARCHIVED">Customer Archived</option>
                      <option value="CUSTOMER_REACTIVATED">Customer Reactivated</option>
                      <option value="CUSTOMER_DELETED">Customer Deleted</option>
                      <option value="SERVICE_COMPLETED">Service Completed</option>
                      <option value="REMINDER_SENT">Reminder Sent</option>
                      <option value="REMINDER_BOOKED">Appointment Booked</option>
                      <option value="TEMPLATE_CREATED">Template Created</option>
                      <option value="TEMPLATE_UPDATED">Template Updated</option>
                      <option value="TEMPLATE_DELETED">Template Deleted</option>
                      <option value="MEMBER_INVITED">Member Invited</option>
                      <option value="MEMBER_ROLE_CHANGED">Role Changed</option>
                      <option value="MEMBER_REMOVED">Member Removed</option>
                      <option value="CSV_IMPORTED">CSV Imported</option>
                      <option value="SUBSCRIPTION_STARTED">Subscription Started</option>
                      <option value="SUBSCRIPTION_CANCELLED">Subscription Cancelled</option>
                      <option value="PAYMENT_RECEIVED">Payment Received</option>
                      <option value="SETTINGS_UPDATED">Settings Updated</option>
                      <option value="WORKSPACE_DELETED">Workspace Deleted</option>
                    </Select>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {isLoadingActivity && activities.length === 0 ? (
                  <div className="space-y-2">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="h-16 bg-gray-100 rounded-xl animate-pulse" />
                    ))}
                  </div>
                ) : activities.length === 0 ? (
                  <div className="text-center py-12 text-gray-500">
                    <Activity className="w-10 h-10 mx-auto mb-3 text-gray-300" />
                    <p className="text-sm">No activities found</p>
                    <p className="text-xs mt-1">Workspace actions will appear here automatically</p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2 divide-y divide-gray-50">
                      {activities.map((activity) => (
                        <div
                          key={activity.id}
                          className="p-3 hover:bg-gray-50/50 rounded-lg transition-colors"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                            <div className="flex items-center gap-3 flex-1 min-w-0">
                              <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center flex-shrink-0">
                                <Activity className="w-4 h-4 text-blue-600" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-gray-900 text-sm">
                                  {getActionTypeLabel(activity.action_type)}
                                </p>
                                <p className="text-xs text-gray-600 truncate">{activity.description}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-3 shrink-0 text-xs text-gray-500">
                              {activity.customer_name && (
                                <span className="flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-700 rounded-full">
                                  <Users className="w-3 h-3" />
                                  {activity.customer_name}
                                </span>
                              )}
                              {activity.user_email && (
                                <span className="flex items-center gap-1 px-2 py-0.5 bg-purple-50 text-purple-700 rounded-full">
                                  <Mail className="w-3 h-3" />
                                  {activity.user_email}
                                </span>
                              )}
                              <span className="whitespace-nowrap">
                                {formatActivityDate(activity.created_at)}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Load More */}
                    {activities.length >= ACTIVITY_PAGE_SIZE && (
                      <div className="pt-4 border-t border-gray-100">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleLoadMoreActivities}
                          disabled={isLoadingActivity}
                          className="w-full"
                          leftIcon={isLoadingActivity ? undefined : <ChevronDown className="w-3.5 h-3.5" />}
                        >
                          {isLoadingActivity ? 'Loading...' : `Load More (${activities.length} shown)`}
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 7: HELP & TOUR */}
        {/* ============================================================== */}
        {activeTab === 'HELP' && (
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>How RenewalDesk Works</CardTitle>
                <CardDescription>
                  The continuous 4-step loop designed for Indian recurring service providers.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3.5 bg-blue-50/60 rounded-xl border border-blue-100">
                    <span className="font-bold text-blue-900 block mb-1">1. Remember</span>
                    <p className="text-blue-700">Calculates next due dates automatically based on interval.</p>
                  </div>
                  <div className="p-3.5 bg-emerald-50/60 rounded-xl border border-emerald-100">
                    <span className="font-bold text-emerald-900 block mb-1">2. Remind</span>
                    <p className="text-emerald-700">Send 1-click WhatsApp messages via wa.me click-to-chat.</p>
                  </div>
                  <div className="p-3.5 bg-indigo-50/60 rounded-xl border border-indigo-100">
                    <span className="font-bold text-indigo-900 block mb-1">3. Book</span>
                    <p className="text-indigo-700">Track customer responses and mark appointments as booked.</p>
                  </div>
                  <div className="p-3.5 bg-purple-50/60 rounded-xl border border-purple-100">
                    <span className="font-bold text-purple-900 block mb-1">4. Repeat</span>
                    <p className="text-purple-700">Marking complete logs revenue and auto-schedules the next visit.</p>
                  </div>
                </div>

                {/* Interactive Hands-On Tutorial Progress */}
                <div className="pt-2 p-5 bg-gradient-to-br from-blue-50/80 via-white to-indigo-50/60 rounded-2xl border border-blue-200/80 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100 pb-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-5 h-5 text-blue-600 shrink-0" />
                        <h3 className="font-bold text-sm text-gray-900">Interactive Hands-On Tutorial</h3>
                        {tutorialState.isCompleted ? (
                          <Badge variant="success">Completed</Badge>
                        ) : tutorialState.isActive ? (
                          <Badge variant="primary">
                            Lesson {tutorialState.currentLesson} of {TUTORIAL_LESSONS.length}
                          </Badge>
                        ) : (
                          <Badge variant="neutral">Not Started</Badge>
                        )}
                      </div>
                      <p className="text-xs text-gray-600">
                        Learn by doing each action directly inside the app: add a customer, send WhatsApp reminders, record bookings, and review revenue.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!tutorialState.isCompleted && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            resumeTutorial();
                            const currentLesson = TUTORIAL_LESSONS.find((l) => l.id === tutorialState.currentLesson);
                            router.push(currentLesson?.route || '/dashboard');
                          }}
                          leftIcon={<Play className="w-3.5 h-3.5" />}
                        >
                          Resume Tutorial
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setIsRedoModalOpen(true)}
                        leftIcon={<RotateCcw className="w-3.5 h-3.5 text-gray-600" />}
                      >
                        Redo Tutorial
                      </Button>
                    </div>
                  </div>

                  {/* 6 Lessons Checklist */}
                  <div className="space-y-2.5">
                    {TUTORIAL_LESSONS.map((lesson) => {
                      const isDone = tutorialState.isCompleted || tutorialState.currentLesson > lesson.id;
                      const isCurrent = !tutorialState.isCompleted && tutorialState.isActive && tutorialState.currentLesson === lesson.id;

                      return (
                        <div
                          key={lesson.id}
                          className={`flex items-start justify-between p-3.5 rounded-xl border transition-colors ${
                            isCurrent
                              ? 'bg-blue-50/70 border-blue-300 ring-1 ring-blue-200'
                              : isDone
                              ? 'bg-emerald-50/40 border-emerald-200/70'
                              : 'bg-white border-gray-200/80 text-gray-500'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <div className="mt-0.5 shrink-0">
                              {isDone ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                              ) : isCurrent ? (
                                <span className="flex h-2.5 w-2.5 relative m-1">
                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-600"></span>
                                </span>
                              ) : (
                                <div className="w-4 h-4 rounded-full border-2 border-gray-300" />
                              )}
                            </div>
                            <div className="space-y-0.5">
                              <p className={`text-xs font-semibold ${isCurrent ? 'text-blue-950 font-bold' : isDone ? 'text-gray-900' : 'text-gray-700'}`}>
                                Lesson {lesson.id}: {lesson.title}
                              </p>
                              <p className="text-[11px] text-gray-500 leading-normal">
                                {lesson.shortDescription}
                              </p>
                            </div>
                          </div>

                          <div className="shrink-0 ml-3">
                            {isDone ? (
                              <Badge variant="success">Done</Badge>
                            ) : isCurrent ? (
                              <Badge variant="primary">In Progress</Badge>
                            ) : (
                              <Badge variant="neutral">Not Done</Badge>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Import CSV Quick Link */}
                <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-gray-50 rounded-xl border border-gray-200">
                  <div className="min-w-0">
                    <p className="font-bold text-xs text-gray-900">Need to import an existing customer ledger?</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">Upload any Excel/CSV sheet with names and phone numbers.</p>
                  </div>
                  <Link href="/import" className="shrink-0">
                    <Button variant="outline" size="sm" leftIcon={Upload} className="w-full sm:w-auto">
                      Import CSV
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>

            {/* Developer Diagnostics (Dev Only) */}
            {isDev && (
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle>Developer Diagnostics</CardTitle>
                      <CardDescription>
                        Visible only in development mode.
                      </CardDescription>
                    </div>
                    <Badge variant={isDatabaseMode ? 'success' : 'warning'}>
                      {isDatabaseMode ? 'Cloud PostgreSQL' : 'Local Storage Demo'}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="p-3 bg-gray-50 rounded-xl">
                    <p className="font-semibold text-gray-700">User: {user ? user.email : 'None'}</p>
                    <p className="font-semibold text-gray-700">Business: {business.name}</p>
                    <p className="font-semibold text-gray-700">Industry: {business.industry}</p>
                  </div>
                  {!isDatabaseMode && (
                    <div className="pt-2">
                      {showResetConfirm ? (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-2">
                          <p className="font-bold text-amber-900">Reset local workspace to initial Kochi AC demo data?</p>
                          <p className="text-amber-800 text-[11px]">This will replace your current demo customers with starter sample records.</p>
                          <div className="flex items-center gap-2 pt-1">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                resetDemoData();
                                setShowResetConfirm(false);
                                toast.success('Sample dataset reset successfully.');
                              }}
                            >
                              Yes, Reset Dataset
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setShowResetConfirm(false)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setShowResetConfirm(true)}
                          leftIcon={RotateCcw}
                        >
                          Reset Sample Dataset
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>

      {/* Modal: Redo Tutorial Confirmation */}
      <Modal
        isOpen={isRedoModalOpen}
        onClose={() => setIsRedoModalOpen(false)}
        title="Restart Interactive Tutorial?"
        icon={<RotateCcw className="w-5 h-5 text-blue-600" />}
        size="md"
      >
        <div className="py-2 space-y-3 text-xs text-gray-600">
          <p>
            This will reset your tutorial progress back to <strong>Lesson 1: Add your first customer</strong> and open the dashboard.
          </p>
          <p>
            You can practice the full 6-step loop again at any time.
          </p>

          <div className="pt-4 border-t border-gray-100 flex items-center justify-end gap-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsRedoModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setIsRedoModalOpen(false);
                redoTutorial();
                router.push('/dashboard');
              }}
            >
              Restart from Lesson 1
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Delete Workspace & DPDP Act Data Erasure Confirmation */}
      <Modal
        isOpen={isDeleteModalOpen}
        onClose={() => {
          if (!isDeleting) {
            setIsDeleteModalOpen(false);
            setDeleteConfirmText('');
            setDeleteError(null);
          }
        }}
        title="Permanently Delete Workspace & All Data?"
        icon={<Trash2 className="w-5 h-5 text-red-600" />}
        size="md"
      >
        <div className="py-2 space-y-4 text-xs text-gray-600">
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl space-y-1.5 text-red-900">
            <p className="font-bold flex items-center gap-1.5 text-red-800">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              Irreversible Action (DPDP Act 2023 Compliance)
            </p>
            <p className="text-[11px] leading-relaxed text-red-700">
              This will permanently purge your shop profile, <strong>{customers.length} customer records</strong>, all equipment, service histories, reminders, and custom WhatsApp message templates from our active database.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-gray-700">
              To confirm, type your business name <span className="font-mono font-bold text-gray-900 select-all">&quot;{business.name}&quot;</span> below:
            </label>
            <Input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => {
                setDeleteConfirmText(e.target.value);
                setDeleteError(null);
              }}
              placeholder={business.name}
              disabled={isDeleting}
              className="font-mono text-xs"
            />
          </div>

          {deleteError && (
            <div className="p-2.5 rounded-lg bg-red-50 text-red-700 text-xs flex items-center gap-1.5 font-medium">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{deleteError}</span>
            </div>
          )}

          <div className="pt-3 border-t border-gray-100 flex items-center justify-end gap-2.5">
            <Button
              variant="outline"
              size="sm"
              disabled={isDeleting}
              onClick={() => {
                setIsDeleteModalOpen(false);
                setDeleteConfirmText('');
                setDeleteError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              isLoading={isDeleting}
              disabled={deleteConfirmText.trim().toLowerCase() !== (business.name || '').trim().toLowerCase()}
              onClick={handleDeleteWorkspace}
              leftIcon={<Trash2 className="w-3.5 h-3.5" />}
            >
              {isDeleting ? 'Erasing Workspace...' : 'Permanently Delete Everything'}
            </Button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
