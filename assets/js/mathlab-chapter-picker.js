/* MathLab shared chapter/topic picker.
   Expected section shape: { id: string, title: string }. */
(function (global) {
  'use strict';

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (char) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char];
    });
  }

  function attach(config) {
    config = config || {};
    var element = typeof config.element === 'string'
      ? document.querySelector(config.element)
      : config.element;
    if (!element) throw new Error('MathLabChapterPicker: target element was not found.');

    var sections = Array.isArray(config.sections) ? config.sections.slice() : [];
    var allId = config.allId || 'all';
    var allLabel = config.allLabel || 'Все разделы';
    var selectedId = config.selectedId || allId;
    var onChange = typeof config.onChange === 'function' ? config.onChange : function () {};
    var toggleSelected = config.toggleSelected === true;
    var menuId = config.menuId || (element.id ? element.id + '-menu' : 'mathlab-chapter-menu');
    var trigger = null;
    var menu = null;
    var destroyed = false;
    var documentEscape = null;

    function getOptions() {
      return [{ id: allId, title: allLabel }].concat(sections);
    }

    if (!getOptions().some(function (section) { return section.id === selectedId; })) selectedId = allId;

    function close(restoreFocus) {
      if (!menu || !trigger) return;
      menu.hidden = true;
      element.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
      if (restoreFocus) trigger.focus();
    }

    function render() {
      var options = getOptions();
      var selected = options.find(function (section) { return section.id === selectedId; }) || options[0];
      element.innerHTML =
        '<button class="chapter-picker-trigger" type="button" aria-haspopup="listbox" aria-expanded="false" aria-controls="' + escapeHtml(menuId) + '">' +
          '<span class="chapter-current">' + escapeHtml(selected.title) + '</span>' +
          '<span class="chapter-chevron" aria-hidden="true"></span>' +
        '</button>' +
        '<div class="chapter-picker-menu" id="' + escapeHtml(menuId) + '" role="listbox" aria-label="' + escapeHtml(element.getAttribute('aria-label') || 'Выбор раздела') + '" hidden>' +
          options.map(function (section) {
            var active = section.id === selected.id;
            return '<button class="chapter-option" type="button" role="option" data-id="' + escapeHtml(section.id) + '" aria-selected="' + (active ? 'true' : 'false') + '">' + escapeHtml(section.title) + '</button>';
          }).join('') +
        '</div>';
      trigger = element.querySelector('.chapter-picker-trigger');
      menu = element.querySelector('.chapter-picker-menu');
      trigger.addEventListener('click', toggle);
      menu.addEventListener('click', choose);
      menu.addEventListener('keydown', keydown);
    }

    function toggle() {
      var willOpen = menu.hidden;
      document.querySelectorAll('.chapter-picker.open').forEach(function (other) {
        if (other !== element) {
          var otherMenu = other.querySelector('.chapter-picker-menu');
          var otherTrigger = other.querySelector('.chapter-picker-trigger');
          if (otherMenu) otherMenu.hidden = true;
          other.classList.remove('open');
          if (otherTrigger) otherTrigger.setAttribute('aria-expanded', 'false');
        }
      });
      menu.hidden = !willOpen;
      element.classList.toggle('open', willOpen);
      trigger.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        var active = menu.querySelector('[aria-selected="true"]') || menu.querySelector('.chapter-option');
        if (active) active.focus();
      }
    }

    function choose(event) {
      var option = event.target.closest ? event.target.closest('.chapter-option') : null;
      if (!option || !menu.contains(option)) return;
      var nextId = option.getAttribute('data-id');
      var wasSelected = nextId === selectedId;
      if (toggleSelected && wasSelected && nextId !== allId) nextId = allId;
      var changed = nextId !== selectedId;
      selectedId = nextId;
      close(false);
      render();
      if (changed) onChange(selectedId === allId ? null : selectedId);
      trigger.focus();
    }

    function keydown(event) {
      var items = Array.prototype.slice.call(menu.querySelectorAll('.chapter-option'));
      var index = items.indexOf(document.activeElement);
      var next = index;
      if (event.key === 'ArrowDown') next = (index + 1 + items.length) % items.length;
      else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      else if (event.key === 'Escape') { event.preventDefault(); close(true); return; }
      else return;
      event.preventDefault();
      if (items[next]) items[next].focus();
    }

    function outsideClick(event) {
      if (!element.contains(event.target)) close(false);
    }

    documentEscape = function (event) {
      if (event.key === 'Escape' && menu && !menu.hidden) close(true);
    };
    document.addEventListener('pointerdown', outsideClick);
    document.addEventListener('keydown', documentEscape);
    render();

    return {
      setValue: function (id) {
        var nextId = id || allId;
        selectedId = getOptions().some(function (section) { return section.id === nextId; }) ? nextId : allId;
        render();
      },
      getValue: function () { return selectedId === allId ? null : selectedId; },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        document.removeEventListener('pointerdown', outsideClick);
        document.removeEventListener('keydown', documentEscape);
        close(false);
        element.innerHTML = '';
      }
    };
  }

  global.MathLabChapterPicker = { attach: attach };
}(window));
