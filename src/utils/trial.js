/**
 * Server-Side 7-Day Free Trial Helper
 * 
 * Calculation Rules:
 * - Registration Day = Day 1
 * - Day 1: 7 days remaining
 * - Day 2: 6 days remaining
 * - Day 3: 5 days remaining
 * - Day 4: 4 days remaining
 * - Day 5: 3 days remaining
 * - Day 6: 2 days remaining
 * - Day 7: Trial expires today
 * - Day 8+: Trial expired
 */
const calculateTrialStatus = (agency) => {
  if (!agency) {
    return { isTrial: false, statusText: '' };
  }

  const planName = (agency.plan || '').toLowerCase();
  const isTrialPlan = planName.includes('trial') || planName.includes('free');

  if (!isTrialPlan) {
    return {
      isTrial: false,
      plan: agency.plan,
      statusText: 'Paid Plan'
    };
  }

  const now = new Date();
  const startDate = new Date(agency.trial_start_date || agency.created_at || now);

  // Set time to midnight (00:00:00) in server timezone to count calendar days
  const startDay = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const todayDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // Difference in calendar days
  const diffTime = todayDay.getTime() - startDay.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24)); // Day 1 = 0 diff

  const dayNumber = Math.max(1, diffDays + 1); // 1-indexed (Day 1, Day 2, ..., Day 7, Day 8)
  const remainingDays = 7 - diffDays;

  let statusText = '';
  let isExpired = false;

  if (dayNumber === 1) {
    statusText = '7 days remaining';
  } else if (dayNumber >= 2 && dayNumber <= 6) {
    statusText = `${remainingDays} days remaining`;
  } else if (dayNumber === 7) {
    statusText = 'Trial expires today';
  } else {
    statusText = 'Trial expired';
    isExpired = true;
  }

  let expiryDate = agency.trial_expiry_date;
  if (!expiryDate) {
    expiryDate = new Date(startDate.getTime() + 7 * 24 * 60 * 60 * 1000);
  }

  return {
    isTrial: true,
    dayNumber,
    remainingDays: Math.max(0, remainingDays),
    statusText,
    isExpired,
    startDate: startDate.toISOString(),
    expiryDate: new Date(expiryDate).toISOString()
  };
};

module.exports = {
  calculateTrialStatus
};
