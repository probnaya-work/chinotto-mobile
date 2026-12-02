/* Safari returns the selected range separately from its suggested share title. */
var ExtensionPreprocessingJS = {
  run: function (arguments) {
    var selected = window.getSelection();
    var text = selected ? selected.toString() : '';
    var field = document.activeElement;
    if (field && (field.tagName === 'TEXTAREA' ||
        (field.tagName === 'INPUT' && (field.type === 'text' || field.type === 'search'))) &&
        typeof field.selectionStart === 'number' && typeof field.selectionEnd === 'number') {
      text = field.value.slice(field.selectionStart, field.selectionEnd);
    }
    arguments.completionFunction({
      url: document.URL,
      title: document.title,
      selectedText: text
    });
  }
};
