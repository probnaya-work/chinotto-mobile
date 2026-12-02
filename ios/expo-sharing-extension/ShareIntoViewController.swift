import UIKit
import UniformTypeIdentifiers

final class ShareIntoViewController: UIViewController {
  private struct Content {
    var url: String?
    var title: String?
    var texts: [String] = []
  }

  private let deliveryID = UUID().uuidString.lowercased()
  private var content: Content?
  private let preview = UILabel()
  private let source = UILabel()
  private let note = UITextField()
  private let saveButton = UIButton(type: .system)
  private let cancelButton = UIButton(type: .system)

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    buildView()

    let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
    Task {
      let loaded = await read(items)
      guard loaded.url != nil || !loaded.texts.isEmpty else {
        preview.text = "This item has no text or web link to save."
        return
      }
      content = loaded
      let text = loaded.texts.joined(separator: "\n\n")
      let excerpt = text.prefix(401)
      preview.text = excerpt.isEmpty ? (loaded.title ?? loaded.url) : String(excerpt.prefix(400))
      if excerpt.count > 400 { preview.text?.append("…") }
      source.text = loaded.url
      source.isHidden = loaded.url == nil || loaded.url == preview.text
      // The note belongs to a linked encounter. A text-only share can be continued in Record.
      note.isHidden = loaded.url == nil
      saveButton.isEnabled = true
    }
  }

  private func buildView() {
    preview.font = .preferredFont(forTextStyle: .body)
    preview.adjustsFontForContentSizeCategory = true
    preview.numberOfLines = 0
    preview.text = "Preparing…"

    source.font = .preferredFont(forTextStyle: .footnote)
    source.adjustsFontForContentSizeCategory = true
    source.textColor = .secondaryLabel
    source.lineBreakMode = .byTruncatingMiddle
    source.isHidden = true

    note.placeholder = "Why keep it? (optional)"
    note.accessibilityLabel = "Why keep it? (optional)"
    note.font = .preferredFont(forTextStyle: .body)
    note.adjustsFontForContentSizeCategory = true
    note.borderStyle = .roundedRect
    note.isHidden = true

    saveButton.configuration = .filled()
    saveButton.configuration?.title = "Save to Chinotto"
    saveButton.isEnabled = false
    saveButton.addTarget(self, action: #selector(save), for: .touchUpInside)

    cancelButton.configuration = .plain()
    cancelButton.configuration?.title = "Cancel"
    cancelButton.addTarget(self, action: #selector(cancel), for: .touchUpInside)

    let actions = UIStackView(arrangedSubviews: [saveButton, cancelButton])
    actions.axis = .vertical
    actions.spacing = 4
    actions.translatesAutoresizingMaskIntoConstraints = false
    let fields = UIStackView(arrangedSubviews: [preview, source, note])
    fields.axis = .vertical
    fields.spacing = 12
    fields.translatesAutoresizingMaskIntoConstraints = false
    let scroll = UIScrollView()
    scroll.keyboardDismissMode = .interactive
    scroll.translatesAutoresizingMaskIntoConstraints = false
    scroll.addSubview(fields)
    view.addSubview(scroll)
    view.addSubview(actions)
    let safe = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      scroll.topAnchor.constraint(equalTo: safe.topAnchor, constant: 24),
      scroll.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 24),
      scroll.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -24),
      scroll.bottomAnchor.constraint(equalTo: actions.topAnchor, constant: -12),
      fields.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor),
      fields.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor),
      fields.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor),
      fields.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
      fields.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor),
      actions.leadingAnchor.constraint(equalTo: scroll.leadingAnchor),
      actions.trailingAnchor.constraint(equalTo: scroll.trailingAnchor),
      actions.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor, constant: -12),
      saveButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
      cancelButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)
    ])
  }

  @objc private func save() {
    guard let content, saveButton.isEnabled else { return }
    saveButton.isEnabled = false
    saveButton.configuration?.showsActivityIndicator = true
    cancelButton.isEnabled = false
    let delivery = ShareDelivery(
      id: deliveryID, capturedAtMs: Date().timeIntervalSince1970 * 1000,
      url: content.url, title: content.title, texts: content.texts,
      note: content.url == nil ? nil : note.text?.trimmingCharacters(in: .whitespacesAndNewlines)
    )
    Task {
      do {
        try await Task.detached(priority: .userInitiated) { try ShareInbox.save(delivery) }.value
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        extensionContext?.completeRequest(returningItems: nil)
      } catch {
        saveButton.configuration?.showsActivityIndicator = false
        saveButton.isEnabled = true
        cancelButton.isEnabled = true
        let alert = UIAlertController(title: "Could not save to Chinotto", message: "The share is still here. Try saving again.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
      }
    }
  }

  @objc private func cancel() {
    extensionContext?.cancelRequest(withError: CocoaError(.userCancelled))
  }

  private func read(_ items: [NSExtensionItem]) async -> Content {
    // Safari's generic text attachment may be its page title, not a quotation.
    // Its preprocessing result identifies the actual selected range, including no selection.
    for item in items {
      for provider in item.attachments ?? [] {
        if let page = await Self.webpage(provider) { return page }
      }
    }
    var content = Content()
    for item in items {
      var texts: [String] = []
      for provider in item.attachments ?? [] {
        if content.url == nil,
           !provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier),
           let url = await Self.load(provider, type: .url), Self.isWebURL(url) {
          content.url = url
          content.title = item.attributedTitle?.string
        }
        if let text = await Self.load(provider, type: .text) { texts.append(text) }
      }
      if let text = item.attributedContentText?.string { texts.append(text) }
      for text in texts {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty, !content.texts.contains(trimmed) { content.texts.append(trimmed) }
      }
    }
    if content.url == nil, content.texts.count == 1, let text = content.texts.first, Self.isWebURL(text) {
      content.url = text
      content.texts.removeAll()
    }
    return content
  }

  private static func isWebURL(_ text: String) -> Bool {
    guard text.rangeOfCharacter(from: .whitespacesAndNewlines) == nil,
          let url = URL(string: text), let scheme = url.scheme?.lowercased()
    else { return false }
    return (scheme == "http" || scheme == "https") && !(url.host?.isEmpty ?? true)
  }

  private static func webpage(_ provider: NSItemProvider) async -> Content? {
    guard provider.hasItemConformingToTypeIdentifier(UTType.propertyList.identifier) else { return nil }
    return await withCheckedContinuation { continuation in
      provider.loadItem(forTypeIdentifier: UTType.propertyList.identifier, options: nil) { value, _ in
        guard let item = value as? [String: Any],
              let page = item[NSExtensionJavaScriptPreprocessingResultsKey] as? [String: Any],
              let url = page["url"] as? String, Self.isWebURL(url),
              let selected = page["selectedText"] as? String else {
          continuation.resume(returning: nil)
          return
        }
        continuation.resume(returning: Content(url: url, title: page["title"] as? String,
          texts: selected.isEmpty ? [] : [selected]))
      }
    }
  }

  private static func load(_ provider: NSItemProvider, type: UTType) async -> String? {
    guard provider.hasItemConformingToTypeIdentifier(type.identifier) else { return nil }
    return await withCheckedContinuation { continuation in
      provider.loadItem(forTypeIdentifier: type.identifier, options: nil) { value, _ in
        if let url = value as? URL { continuation.resume(returning: url.absoluteString) }
        else if let text = value as? String { continuation.resume(returning: text) }
        else if let rich = value as? NSAttributedString { continuation.resume(returning: rich.string) }
        else if let data = value as? Data { continuation.resume(returning: String(data: data, encoding: .utf8)) }
        else { continuation.resume(returning: nil) }
      }
    }
  }
}
