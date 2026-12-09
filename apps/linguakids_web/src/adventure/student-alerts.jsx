import {useEffect, useRef} from 'react';
import Swal from 'sweetalert2';
import {DAILY_SENTENCES, practiceDayNumber} from '../daily-translation';
import './student-alerts.css';

function alertMotion(reducedMotion, animation) {
  return {
    showClass: {popup: reducedMotion ? '' : animation},
    hideClass: {popup: ''},
  };
}

export function DailyPracticeReminder({learnerId, progress, enabled, language, reducedMotion, onStart}) {
  const {day, completed, first_day: firstDay} = progress ?? {};
  const shown = useRef(null);
  const start = useRef(onStart);
  start.current = onStart;

  useEffect(() => {
    if (!enabled || !learnerId || !day || completed >= DAILY_SENTENCES) return;
    const key = `linguakids.daily-translation-reminder.${learnerId}`;
    const reminder = `${key}:${day}`;
    if (shown.current === reminder) return;

    const english = language === 'en';
    const dayNumber = practiceDayNumber(day, firstDay);
    const title = english ? 'Daily translation' : 'Pagsasalin araw-araw';
    let popup;
    let pendingTimer;
    let active = true;

    function showWhenReady() {
      try {
        if (localStorage.getItem(key) === day) return;
      } catch {
        // The ref still prevents repeat reminders if browser storage is unavailable.
      }
      if (document.hidden || document.querySelector('dialog[open]') || Swal.isVisible()) {
        pendingTimer = window.setTimeout(showWhenReady, 1_000);
        return;
      }
      shown.current = reminder;
      try { localStorage.setItem(key, day); } catch {}
      const result = Swal.fire({
        titleText: dayNumber ? `${title} · ${english ? 'Day' : 'Araw'} ${dayNumber}` : title,
        text: completed > 0
          ? (english ? `You’ve practiced ${completed} of ${DAILY_SENTENCES} sentences today.` :
            `Nakapagsanay ka na ng ${completed} sa ${DAILY_SENTENCES} pangungusap ngayong araw.`)
          : (english ? 'Practice 10 sentences and earn today’s badge.' :
            'Magsanay ng 10 pangungusap at kunin ang medalya ngayong araw.'),
        confirmButtonText: completed > 0
          ? (english ? 'Continue practice' : 'Ituloy ang pagsasanay')
          : (english ? 'Start practice' : 'Magsimula'),
        cancelButtonText: english ? 'Later' : 'Mamaya',
        showCancelButton: true,
        allowOutsideClick: false,
        heightAuto: false,
        buttonsStyling: false,
        customClass: {popup: 'student-practice-alert', confirmButton: 'student-alert-primary', cancelButton: 'student-alert-secondary'},
        ...alertMotion(reducedMotion, 'student-practice-alert-enter'),
      });
      popup = Swal.getPopup();
      void result.then(({isConfirmed}) => {
        if (active && isConfirmed) start.current();
      });
    }

    pendingTimer = window.setTimeout(showWhenReady, 0);
    return () => {
      active = false;
      window.clearTimeout(pendingTimer);
      if (popup && Swal.getPopup() === popup) Swal.close();
    };
  }, [learnerId, day, completed, firstDay, enabled, language, reducedMotion]);
  return null;
}

export function showActivitySuccess({language, reducedMotion}) {
  if (Swal.isVisible() || document.querySelector('dialog[open]')) return;
  try {
    void Swal.fire({
      toast: true,
      position: 'top-end',
      titleText: language === 'en' ? 'Activity complete!' : 'Tapos na ang gawain!',
      showConfirmButton: false,
      timer: 2600,
      customClass: {popup: 'student-activity-alert'},
      ...alertMotion(reducedMotion, 'student-activity-alert-enter'),
    });
  } catch {
    // A celebration failure must never hide the saved activity result.
    Swal.close();
  }
}
