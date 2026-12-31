#import <React/RCTViewManager.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <UIKit/UIKit.h>

static NSURL *WebURL(NSString *value) {
  NSURLComponents *parts = [NSURLComponents componentsWithString:value];
  if (!([parts.scheme.lowercaseString isEqual:@"https"] || [parts.scheme.lowercaseString isEqual:@"http"]) ||
      !parts.host.length || parts.user.length || parts.password.length) return nil;
  return parts.URL;
}

static NSRegularExpression *LabelledLinks(void) {
  return [NSRegularExpression regularExpressionWithPattern:@"\\[((?:\\\\[\\\\\\[\\]]|[^\\]\\\\\\n])+)\\]\\((https?://[^\\s)]+)\\)"
    options:NSRegularExpressionCaseInsensitive error:nil];
}

static NSAttributedString *DecodeLinks(NSString *source) {
  NSMutableAttributedString *result = [[NSMutableAttributedString alloc] initWithString:@""];
  NSUInteger end = 0;
  for (NSTextCheckingResult *match in [LabelledLinks() matchesInString:source options:0 range:NSMakeRange(0, source.length)]) {
    [result appendAttributedString:[[NSAttributedString alloc] initWithString:[source substringWithRange:NSMakeRange(end, match.range.location - end)]]];
    NSURL *url = WebURL([source substringWithRange:[match rangeAtIndex:2]]);
    if (url) {
      NSString *label = [source substringWithRange:[match rangeAtIndex:1]];
      NSRegularExpression *escapes = [NSRegularExpression regularExpressionWithPattern:@"\\\\([\\\\\\[\\]])" options:0 error:nil];
      label = [escapes stringByReplacingMatchesInString:label options:0 range:NSMakeRange(0, label.length) withTemplate:@"$1"];
      [result appendAttributedString:[[NSAttributedString alloc] initWithString:label attributes:@{NSLinkAttributeName: url}]];
    } else {
      [result appendAttributedString:[[NSAttributedString alloc] initWithString:[source substringWithRange:match.range]]];
    }
    end = NSMaxRange(match.range);
  }
  [result appendAttributedString:[[NSAttributedString alloc] initWithString:[source substringFromIndex:end]]];
  return result;
}

static NSString *EncodeLinks(NSAttributedString *text) {
  NSMutableString *result = [NSMutableString string];
  [text enumerateAttribute:NSLinkAttributeName inRange:NSMakeRange(0, text.length) options:0 usingBlock:^(id value, NSRange range, BOOL *stop) {
    NSString *label = [text.string substringWithRange:range];
    NSString *href = [value isKindOfClass:NSURL.class] ? [value absoluteString] : value;
    NSURL *url = [href isKindOfClass:NSString.class] ? WebURL(href) : nil;
    if (!url || [label isEqual:href]) { [result appendString:label]; return; }
    NSString *destination = [[url.absoluteString stringByReplacingOccurrencesOfString:@"(" withString:@"%28"]
      stringByReplacingOccurrencesOfString:@")" withString:@"%29"];
    NSArray<NSString *> *lines = [label componentsSeparatedByString:@"\n"];
    for (NSUInteger index = 0; index < lines.count; index++) {
      if (index) [result appendString:@"\n"];
      if (!lines[index].length) continue;
      NSString *escaped = [[[lines[index] stringByReplacingOccurrencesOfString:@"\\" withString:@"\\\\"]
        stringByReplacingOccurrencesOfString:@"[" withString:@"\\["] stringByReplacingOccurrencesOfString:@"]" withString:@"\\]"];
      [result appendFormat:@"[%@](%@)", escaped, destination];
    }
  }];
  return result;
}

@interface ChinottoLinkedTextView : UITextView <UITextViewDelegate>
@property (nonatomic, copy) NSString *value;
@property (nonatomic, copy) NSString *pendingValue;
@property (nonatomic, copy) RCTDirectEventBlock onLinkedChange;
@property (nonatomic, copy) RCTDirectEventBlock onLinkedContentSizeChange;
@property (nonatomic, copy) RCTDirectEventBlock onLinkedSubmitEditing;
@property (nonatomic, copy) RCTDirectEventBlock onLinkedFocus;
@property (nonatomic, copy) RCTDirectEventBlock onLinkedBlur;
@property (nonatomic, copy) NSString *placeholder;
@property (nonatomic, strong) UIColor *placeholderColor;
@property (nonatomic, copy) NSString *textFontFamily;
@property (nonatomic) CGFloat textFontSize;
@property (nonatomic, strong) UIColor *foregroundColor;
@property (nonatomic, strong) UIColor *linkColor;
@property (nonatomic) CGFloat textLineHeight;
@property (nonatomic) CGFloat verticalPadding;
@property (nonatomic) BOOL autoFocus;
@property (nonatomic) NSInteger focusRequest;
@property (nonatomic) NSInteger blurRequest;
@property (nonatomic) BOOL submitOnReturn;
@property (nonatomic) BOOL darkKeyboard;
@property (nonatomic) BOOL canEdit;
@property (nonatomic) NSInteger eventCount;
@property (nonatomic) NSInteger mostRecentEventCount;
@property (nonatomic, strong) UILabel *placeholderLabel;
@property (nonatomic) CGFloat reportedHeight;
@end

@implementation ChinottoLinkedTextView
- (instancetype)initWithFrame:(CGRect)frame textContainer:(NSTextContainer *)container {
  if ((self = [super initWithFrame:frame textContainer:container])) {
    self.delegate = self;
    self.backgroundColor = UIColor.clearColor;
    self.textContainer.lineFragmentPadding = 0;
    self.textContainerInset = UIEdgeInsetsZero;
    self.autocapitalizationType = UITextAutocapitalizationTypeNone;
    self.allowsEditingTextAttributes = YES;
    self.adjustsFontForContentSizeCategory = NO; // React supplies the already-scaled font size.
    self.canEdit = YES;
    self.placeholderLabel = [UILabel new];
    self.placeholderLabel.userInteractionEnabled = NO;
    self.placeholderLabel.isAccessibilityElement = NO;
    [self addSubview:self.placeholderLabel];
  }
  return self;
}
- (void)setValue:(NSString *)value {
  self.pendingValue = value ?: @"";
}
- (void)didSetProps:(NSArray<NSString *> *)props {
  NSString *value = self.pendingValue;
  if (!value) return;
  // A delayed JS render must not replace newer native keystrokes or an IME composition.
  if (self.markedTextRange || self.mostRecentEventCount < self.eventCount || [value isEqual:EncodeLinks(self.attributedText)]) return;
  NSRange selection = self.selectedRange;
  _value = [value copy];
  self.attributedText = DecodeLinks(value ?: @"");
  self.selectedRange = NSMakeRange(MIN(selection.location, self.text.length), 0);
  [self restyle];
}
- (void)setMostRecentEventCount:(NSInteger)count { _mostRecentEventCount = count; }
- (void)setTextFontFamily:(NSString *)value { _textFontFamily = value; [self restyle]; }
- (void)setTextFontSize:(CGFloat)value { _textFontSize = value; [self restyle]; }
- (void)setForegroundColor:(UIColor *)value { _foregroundColor = value; [self restyle]; }
- (void)setLinkColor:(UIColor *)value { _linkColor = value; [self restyle]; }
- (void)setTextLineHeight:(CGFloat)value { _textLineHeight = value; [self restyle]; }
- (void)setVerticalPadding:(CGFloat)value { _verticalPadding = value; [self restyle]; }
- (void)setPlaceholder:(NSString *)value { _placeholder = value; [self restyle]; }
- (void)setPlaceholderColor:(UIColor *)value { _placeholderColor = value; [self restyle]; }
- (void)setCanEdit:(BOOL)value { _canEdit = value; self.editable = value; }
- (void)setFocusRequest:(NSInteger)value {
  _focusRequest = value;
  if (value > 0) { if (self.window) [self becomeFirstResponder]; else self.autoFocus = YES; }
}
- (void)setBlurRequest:(NSInteger)value {
  _blurRequest = value;
  if (value > 0) { self.autoFocus = NO; [self resignFirstResponder]; }
}
- (void)setDarkKeyboard:(BOOL)value { _darkKeyboard = value; self.keyboardAppearance = value ? UIKeyboardAppearanceDark : UIKeyboardAppearanceLight; }
- (void)setSubmitOnReturn:(BOOL)value { _submitOnReturn = value; self.returnKeyType = value ? UIReturnKeyDone : UIReturnKeyDefault; }
- (void)restyle {
  id typingLink = self.typingAttributes[NSLinkAttributeName];
  UIFont *font = [UIFont fontWithName:self.textFontFamily ?: @"" size:self.textFontSize ?: 20] ?: [UIFont systemFontOfSize:self.textFontSize ?: 20];
  NSMutableParagraphStyle *paragraph = [NSMutableParagraphStyle new];
  paragraph.minimumLineHeight = self.textLineHeight;
  paragraph.maximumLineHeight = self.textLineHeight;
  NSDictionary *base = @{NSFontAttributeName: font, NSForegroundColorAttributeName: self.foregroundColor ?: UIColor.labelColor,
    NSParagraphStyleAttributeName: paragraph};
  [self.textStorage addAttributes:base range:NSMakeRange(0, self.textStorage.length)];
  NSMutableDictionary *typing = [base mutableCopy];
  if (typingLink) typing[NSLinkAttributeName] = typingLink;
  self.typingAttributes = typing;
  self.linkTextAttributes = @{NSForegroundColorAttributeName: self.linkColor ?: self.tintColor, NSUnderlineStyleAttributeName: @(NSUnderlineStyleSingle)};
  self.textContainerInset = UIEdgeInsetsMake(self.verticalPadding, 0, self.verticalPadding, 0);
  self.placeholderLabel.text = self.placeholder;
  self.placeholderLabel.font = font;
  self.placeholderLabel.textColor = self.placeholderColor ?: UIColor.placeholderTextColor;
  self.placeholderLabel.hidden = self.text.length > 0;
  [self setNeedsLayout];
}
- (void)didMoveToWindow {
  [super didMoveToWindow];
  if (self.window && self.autoFocus) [self becomeFirstResponder];
}
- (void)layoutSubviews {
  [super layoutSubviews];
  self.placeholderLabel.frame = CGRectMake(0, self.verticalPadding, self.bounds.size.width, self.font.lineHeight ?: 26);
  if (self.bounds.size.width <= 0) return;
  CGFloat height = ceil([self sizeThatFits:CGSizeMake(self.bounds.size.width, CGFLOAT_MAX)].height);
  if (fabs(height - self.reportedHeight) > 0.5) {
    self.reportedHeight = height;
    if (self.onLinkedContentSizeChange) self.onLinkedContentSizeChange(@{@"height": @(height)});
  }
}
- (void)textViewDidChange:(UITextView *)view {
  [self restyle];
  self.eventCount += 1;
  if (self.onLinkedChange) self.onLinkedChange(@{@"text": EncodeLinks(self.attributedText), @"eventCount": @(self.eventCount)});
}
- (void)textViewDidBeginEditing:(UITextView *)view { if (self.onLinkedFocus) self.onLinkedFocus(@{}); }
- (void)textViewDidEndEditing:(UITextView *)view { if (self.onLinkedBlur) self.onLinkedBlur(@{}); }
- (BOOL)textView:(UITextView *)view shouldChangeTextInRange:(NSRange)range replacementText:(NSString *)text {
  if (self.submitOnReturn && [text isEqual:@"\n"] && !self.markedTextRange) {
    if (self.onLinkedSubmitEditing) self.onLinkedSubmitEditing(@{@"text": EncodeLinks(self.attributedText)});
    return NO;
  }
  return YES;
}
- (NSURL *)linkInRange:(NSRange)range effectiveRange:(NSRange *)effective {
  if (!self.text.length) return nil;
  NSUInteger index = MIN(range.location, self.text.length - 1);
  id link = [self.attributedText attribute:NSLinkAttributeName atIndex:index effectiveRange:effective];
  NSURL *url = [link isKindOfClass:NSURL.class] ? WebURL([link absoluteString]) : ([link isKindOfClass:NSString.class] ? WebURL(link) : nil);
  if (url) return url;
  NSDataDetector *detector = [NSDataDetector dataDetectorWithTypes:NSTextCheckingTypeLink error:nil];
  for (NSTextCheckingResult *match in [detector matchesInString:self.text options:0 range:NSMakeRange(0, self.text.length)]) {
    if (NSLocationInRange(index, match.range) && WebURL(match.URL.absoluteString)) {
      if (effective) *effective = match.range;
      return match.URL;
    }
  }
  return nil;
}
- (UIMenu *)textView:(UITextView *)view editMenuForTextInRange:(NSRange)range suggestedActions:(NSArray<UIMenuElement *> *)suggested {
  NSRange linkRange = range;
  NSURL *url = [self linkInRange:range effectiveRange:&linkRange];
  NSMutableArray *actions = [suggested mutableCopy];
  __weak typeof(self) weakSelf = self;
  if (url) [actions addObject:[UIAction actionWithTitle:@"Open Link" image:[UIImage systemImageNamed:@"arrow.up.right.square"] identifier:nil handler:^(UIAction *action) {
    [UIApplication.sharedApplication openURL:url options:@{} completionHandler:^(BOOL success) {
      if (!success) [weakSelf showError:@"Could not open this link."];
    }];
  }]];
  if (range.length || url) [actions addObject:[UIAction actionWithTitle:url ? @"Edit Link…" : @"Add Link…" image:[UIImage systemImageNamed:@"link"] identifier:nil handler:^(UIAction *action) {
    [weakSelf editLinkAtRange:url ? linkRange : range url:url];
  }]];
  if (url) [actions addObject:[UIAction actionWithTitle:@"Remove Link" image:nil identifier:nil handler:^(UIAction *action) {
    ChinottoLinkedTextView *view = weakSelf;
    if (NSMaxRange(linkRange) > view.text.length) return;
    NSMutableAttributedString *replacement = [[view.attributedText attributedSubstringFromRange:linkRange] mutableCopy];
    [replacement removeAttribute:NSLinkAttributeName range:NSMakeRange(0, replacement.length)];
    [view replaceRange:linkRange with:replacement];
  }]];
  return [UIMenu menuWithChildren:actions];
}
- (UIViewController *)presenter {
  UIResponder *next = self;
  while (next && ![next isKindOfClass:UIViewController.class]) next = next.nextResponder;
  return (UIViewController *)next;
}
- (void)showError:(NSString *)message {
  UIAlertController *alert = [UIAlertController alertControllerWithTitle:message message:nil preferredStyle:UIAlertControllerStyleAlert];
  [alert addAction:[UIAlertAction actionWithTitle:@"OK" style:UIAlertActionStyleCancel handler:nil]];
  [[self presenter] presentViewController:alert animated:YES completion:nil];
}
- (void)editLinkAtRange:(NSRange)range url:(NSURL *)url {
  if (!range.length || NSMaxRange(range) > self.text.length) return;
  UIAlertController *alert = [UIAlertController alertControllerWithTitle:url ? @"Edit Link" : @"Add Link" message:nil preferredStyle:UIAlertControllerStyleAlert];
  [alert addTextFieldWithConfigurationHandler:^(UITextField *field) {
    field.placeholder = @"https://"; field.text = url.absoluteString;
    field.keyboardType = UIKeyboardTypeURL; field.autocapitalizationType = UITextAutocapitalizationTypeNone;
    field.autocorrectionType = UITextAutocorrectionTypeNo;
  }];
  __weak typeof(self) weakSelf = self;
  [alert addAction:[UIAlertAction actionWithTitle:@"Cancel" style:UIAlertActionStyleCancel handler:^(UIAlertAction *action) { [weakSelf becomeFirstResponder]; }]];
  [alert addAction:[UIAlertAction actionWithTitle:@"Save" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
    ChinottoLinkedTextView *view = weakSelf;
    NSString *href = [alert.textFields.firstObject.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    NSURL *destination = WebURL(href);
    if (!destination) {
      [view showError:@"Enter a complete http:// or https:// link."];
      return;
    }
    if (NSMaxRange(range) > view.text.length) return;
    NSMutableAttributedString *replacement = [[view.attributedText attributedSubstringFromRange:range] mutableCopy];
    [replacement addAttribute:NSLinkAttributeName value:destination range:NSMakeRange(0, replacement.length)];
    [view replaceRange:range with:replacement];
    [view becomeFirstResponder];
  }]];
  [[self presenter] presentViewController:alert animated:YES completion:nil];
}
- (void)replaceRange:(NSRange)range with:(NSAttributedString *)replacement {
  NSAttributedString *before = [self.attributedText copy];
  NSRange selection = self.selectedRange;
  [self.undoManager registerUndoWithTarget:self handler:^(ChinottoLinkedTextView *view) { [view restoreText:before selection:selection]; }];
  [self.inputDelegate textWillChange:self];
  [self.textStorage replaceCharactersInRange:range withAttributedString:replacement];
  self.selectedRange = NSMakeRange(range.location + replacement.length, 0);
  [self.inputDelegate textDidChange:self];
  [self textViewDidChange:self];
}
- (void)restoreText:(NSAttributedString *)text selection:(NSRange)selection {
  NSAttributedString *before = [self.attributedText copy];
  NSRange previousSelection = self.selectedRange;
  [self.undoManager registerUndoWithTarget:self handler:^(ChinottoLinkedTextView *view) { [view restoreText:before selection:previousSelection]; }];
  self.attributedText = text;
  self.selectedRange = selection;
  [self textViewDidChange:self];
}
- (void)paste:(id)sender {
  UIPasteboard *board = UIPasteboard.generalPasteboard;
  NSAttributedString *incoming = nil;
  // RTF carries link attributes without loading HTML resources.
  NSData *rtf = [board dataForPasteboardType:UTTypeRTF.identifier];
  if (rtf) incoming = [[NSAttributedString alloc] initWithData:rtf options:@{NSDocumentTypeDocumentAttribute: NSRTFTextDocumentType} documentAttributes:nil error:nil];
  if (!incoming) {
    NSData *html = [board dataForPasteboardType:UTTypeHTML.identifier];
    NSString *source = html ? [[NSString alloc] initWithData:html encoding:NSUTF8StringEncoding] : nil;
    if (source) {
      // Rebuild only text, line breaks and anchors. No images, CSS, scripts or external loads.
      NSMutableString *safe = [NSMutableString string];
      NSRegularExpression *tags = [NSRegularExpression regularExpressionWithPattern:@"<[^>]*>" options:0 error:nil];
      NSUInteger end = 0;
      for (NSTextCheckingResult *tag in [tags matchesInString:source options:0 range:NSMakeRange(0, source.length)]) {
        [safe appendString:[source substringWithRange:NSMakeRange(end, tag.range.location - end)]];
        NSString *markup = [source substringWithRange:tag.range];
        NSRegularExpression *anchor = [NSRegularExpression regularExpressionWithPattern:@"^<a\\s[^>]*href\\s*=\\s*([\"'])(.*?)\\1" options:NSRegularExpressionCaseInsensitive error:nil];
        NSTextCheckingResult *match = [anchor firstMatchInString:markup options:0 range:NSMakeRange(0, markup.length)];
        if (match) {
          NSString *href = [markup substringWithRange:[match rangeAtIndex:2]];
          if (WebURL([href stringByReplacingOccurrencesOfString:@"&amp;" withString:@"&"])) {
            [safe appendFormat:@"<a href=\"%@\">", [href stringByReplacingOccurrencesOfString:@"\"" withString:@"&quot;"]];
          }
        } else if ([markup.lowercaseString isEqual:@"</a>"]) [safe appendString:@"</a>"];
        else if ([markup rangeOfString:@"^<(?:br\\b|/(?:p|div|li|h[1-6])\\b)" options:NSRegularExpressionSearch | NSCaseInsensitiveSearch].location != NSNotFound) [safe appendString:@"<br>"];
        end = NSMaxRange(tag.range);
      }
      [safe appendString:[source substringFromIndex:end]];
      incoming = [[NSAttributedString alloc] initWithData:[safe dataUsingEncoding:NSUTF8StringEncoding]
        options:@{NSDocumentTypeDocumentAttribute: NSHTMLTextDocumentType, NSCharacterEncodingDocumentAttribute: @(NSUTF8StringEncoding)} documentAttributes:nil error:nil];
    }
  }
  if (!incoming) {
    NSString *plain = board.string;
    if (!plain) return; // Denied paste/image-only clipboard must not erase the selection.
    incoming = DecodeLinks(plain);
  }
  if (!incoming.length) return;
  NSMutableAttributedString *clean = [[NSMutableAttributedString alloc] initWithString:incoming.string attributes:self.typingAttributes];
  [incoming enumerateAttribute:NSLinkAttributeName inRange:NSMakeRange(0, incoming.length) options:0 usingBlock:^(id value, NSRange range, BOOL *stop) {
    NSString *href = [value isKindOfClass:NSURL.class] ? [value absoluteString] : value;
    if ([href isKindOfClass:NSString.class] && WebURL(href)) [clean addAttribute:NSLinkAttributeName value:WebURL(href) range:range];
  }];
  [self replaceRange:self.selectedRange with:clean];
}
- (void)copy:(id)sender {
  if (!self.selectedRange.length) return;
  NSAttributedString *selection = [self.attributedText attributedSubstringFromRange:self.selectedRange];
  NSData *rtf = [selection dataFromRange:NSMakeRange(0, selection.length) documentAttributes:@{NSDocumentTypeDocumentAttribute:NSRTFTextDocumentType} error:nil];
  NSData *html = [selection dataFromRange:NSMakeRange(0, selection.length) documentAttributes:@{NSDocumentTypeDocumentAttribute:NSHTMLTextDocumentType} error:nil];
  NSMutableDictionary *item = [@{UTTypeUTF8PlainText.identifier: EncodeLinks(selection)} mutableCopy];
  if (rtf) item[UTTypeRTF.identifier] = rtf;
  if (html) item[UTTypeHTML.identifier] = html;
  UIPasteboard.generalPasteboard.items = @[item];
}
- (void)cut:(id)sender {
  if (!self.selectedRange.length) return;
  [self copy:sender]; [self replaceRange:self.selectedRange with:[[NSAttributedString alloc] initWithString:@""]];
}
@end

@interface ChinottoLinkedTextInputManager : RCTViewManager
@end
@implementation ChinottoLinkedTextInputManager
RCT_EXPORT_MODULE(ChinottoLinkedTextInput)
+ (BOOL)requiresMainQueueSetup { return YES; }
- (UIView *)view { return [[ChinottoLinkedTextView alloc] initWithFrame:CGRectZero textContainer:nil]; }
RCT_EXPORT_VIEW_PROPERTY(mostRecentEventCount, NSInteger)
RCT_EXPORT_VIEW_PROPERTY(value, NSString)
RCT_EXPORT_VIEW_PROPERTY(onLinkedChange, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onLinkedContentSizeChange, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onLinkedSubmitEditing, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onLinkedFocus, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onLinkedBlur, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(placeholder, NSString)
RCT_EXPORT_VIEW_PROPERTY(placeholderColor, UIColor)
RCT_EXPORT_VIEW_PROPERTY(textFontFamily, NSString)
RCT_EXPORT_VIEW_PROPERTY(textFontSize, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(textLineHeight, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(verticalPadding, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(foregroundColor, UIColor)
RCT_EXPORT_VIEW_PROPERTY(linkColor, UIColor)
RCT_EXPORT_VIEW_PROPERTY(autoFocus, BOOL)
RCT_EXPORT_VIEW_PROPERTY(focusRequest, NSInteger)
RCT_EXPORT_VIEW_PROPERTY(blurRequest, NSInteger)
RCT_EXPORT_VIEW_PROPERTY(submitOnReturn, BOOL)
RCT_EXPORT_VIEW_PROPERTY(darkKeyboard, BOOL)
RCT_EXPORT_VIEW_PROPERTY(canEdit, BOOL)
@end
