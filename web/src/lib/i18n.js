export const DICTIONARIES = {
  en: {
    brandName: 'Smart Clinic OS',
    tagline: 'Predictable Time, Effortless Care, Unified Data',
    nav: {
      product: 'Product',
      solutions: 'Solutions',
      directory: 'Find Doctors',
      marketplace: 'Home Care',
      pricing: 'Pricing',
      login: 'Sign In',
      getStarted: 'Get Started',
      requestDemo: 'Request Demo',
    },
    queueStates: {
      APPOINTMENT_CONFIRMED: 'Appointment Confirmed',
      WAITING_AT_HOME: 'Waiting Comfortably at Home',
      PREPARE_TO_LEAVE: 'Prepare to Leave Soon',
      LEAVE_NOW: 'Leave Now for Clinic',
      TRAVELLING: 'Travelling to Clinic',
      ARRIVED_AT_CLINIC: 'Arrived at Clinic',
      CHECKED_IN: 'Checked In at Desk',
      NEXT_IN_QUEUE: 'You Are Next in Queue',
      CONSULTATION_IN_PROGRESS: 'Consultation in Progress',
      CONSULTATION_COMPLETED: 'Consultation Completed',
      DOCTOR_DELAYED: 'Doctor Running Behind Schedule',
      QUEUE_PAUSED: 'Queue Temporarily Paused',
      APPOINTMENT_MISSED: 'Appointment Missed',
      APPOINTMENT_CANCELLED: 'Appointment Cancelled',
    },
    common: {
      search: 'Search',
      loading: 'Loading...',
      retry: 'Try Again',
      save: 'Save Changes',
      cancel: 'Cancel',
      confirm: 'Confirm',
      logout: 'Sign Out',
      lightMode: 'Light Mode',
      darkMode: 'Dark Mode',
    },
  },
  hi: {
    brandName: 'स्मार्ट क्लिनिक ओएस',
    tagline: 'अनुमानित समय, सहज देखभाल, एकीकृत स्वास्थ्य डेटा',
    nav: {
      product: 'उत्पाद',
      solutions: 'समाधान',
      directory: 'डॉक्टर खोजें',
      marketplace: 'होम केयर',
      pricing: 'मूल्य योजनाएं',
      login: 'लॉग इन',
      getStarted: 'शुरू करें',
      requestDemo: 'डेमो बुक करें',
    },
    queueStates: {
      APPOINTMENT_CONFIRMED: 'अपॉइंटमेंट कन्फर्म हो गया',
      WAITING_AT_HOME: 'घर पर प्रतीक्षा करें',
      PREPARE_TO_LEAVE: 'निकलने की तैयारी करें',
      LEAVE_NOW: 'क्लिनिक के लिए अभी निकलें',
      TRAVELLING: 'क्लिनिक के रास्ते में',
      ARRIVED_AT_CLINIC: 'क्लिनिक पहुंच गए',
      CHECKED_IN: 'रिसेप्शन पर चेक-इन पूर्ण',
      NEXT_IN_QUEUE: 'आपकी बारी अगली है',
      CONSULTATION_IN_PROGRESS: 'परामर्श जारी है',
      CONSULTATION_COMPLETED: 'परामर्श पूर्ण हुआ',
      DOCTOR_DELAYED: 'डॉक्टर के समय में देरी है',
      QUEUE_PAUSED: 'कतार अस्थायी रूप से रुकी है',
      APPOINTMENT_MISSED: 'अपॉइंटमेंट छूट गया',
      APPOINTMENT_CANCELLED: 'अपॉइंटमेंट रद्द किया गया',
    },
    common: {
      search: 'खोजें',
      loading: 'लोड हो रहा है...',
      retry: 'पुनः प्रयास करें',
      save: 'सहेजें',
      cancel: 'रद्द करें',
      confirm: 'पुष्टि करें',
      logout: 'लॉग आउट',
      lightMode: 'लाइट मोड',
      darkMode: 'डार्क मोड',
    },
  },
};

export function formatINR(amount) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: Number.isInteger(Number(amount)) ? 0 : 2,
  }).format(Number(amount || 0));
}

export function formatTimeIST(isoOrTime) {
  if (!isoOrTime) return '--:--';
  if (/^\d{2}:\d{2}$/.test(isoOrTime)) return isoOrTime;
  const d = new Date(isoOrTime);
  if (Number.isNaN(d.getTime())) return String(isoOrTime);
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

export function formatDateIN(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
