(function () {
  var form = document.getElementById('scan-form');
  var errorBox = document.getElementById('form-error');
  var submit = document.getElementById('submit');
  var siteKey = window.OMAG_A11Y_TURNSTILE_SITEKEY;
  var turnstileId = null;

  // Optional Cloudflare Turnstile bot check (on when a site key is configured).
  if (siteKey) {
    window.onTurnstileLoad = function () {
      turnstileId = window.turnstile.render('#bot-check', { sitekey: siteKey, theme: 'light' });
    };
    var s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoad&render=explicit';
    s.async = true;
    document.head.appendChild(s);
    document.getElementById('bot-check').hidden = false;
  }

  function showError(msg, field) {
    errorBox.textContent = msg;
    errorBox.hidden = false;
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    } else {
      errorBox.focus();
    }
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    errorBox.hidden = true;
    form.querySelectorAll('[aria-invalid]').forEach(function (el) { el.removeAttribute('aria-invalid'); });

    var url = form.url.value.trim();
    var email = form.email.value.trim();
    if (!url) return showError('Please enter your town\'s web address.', form.url);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showError('Please check the email address.', form.email);

    var token = '';
    if (siteKey) {
      token = window.turnstile && turnstileId !== null ? window.turnstile.getResponse(turnstileId) : '';
      if (!token) return showError('Please complete the "verify you are human" check.');
    }

    submit.disabled = true;
    submit.textContent = 'Starting…';
    try {
      var res = await fetch(window.OMAG_A11Y_API + '/scans', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          url: url,
          email: email,
          orgName: form.orgName.value.trim(),
          population: form.population.value,
          website: form.website.value,
          turnstileToken: token,
        }),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.id) throw new Error(data.error || 'Something went wrong. Please try again.');
      window.location.href = 'report.html?id=' + encodeURIComponent(data.id);
    } catch (err) {
      showError(err.message || 'We couldn\'t reach the checker. Please try again.');
      if (siteKey && window.turnstile && turnstileId !== null) window.turnstile.reset(turnstileId);
      submit.disabled = false;
      submit.textContent = 'Check my website';
    }
  });
})();
