#import <XCTest/XCTest.h>
#import "../Chinotto/LinkedTextInput.m"

@interface LinkedTextInputTests : XCTestCase
@end
@implementation LinkedTextInputTests
- (ChinottoLinkedTextView *)editor:(NSString *)body {
  ChinottoLinkedTextView *view = [[ChinottoLinkedTextView alloc] initWithFrame:CGRectMake(0, 0, 320, 100) textContainer:nil];
  view.value = body;
  [view didSetProps:@[@"value"]];
  return view;
}
- (void)testThreeLinksRoundTripWithUnicodeAndEscapedLabels {
  NSString *body = @"Лёша 🥐\n[First](https://one.test/a?q=1&b=2)\n[Second \\[read\\]](https://two.test/b%28c%29)\n[Third](https://three.test/c)";
  NSAttributedString *decoded = DecodeLinks(body);
  XCTAssertEqualObjects(decoded.string, @"Лёша 🥐\nFirst\nSecond [read]\nThird");
  XCTAssertEqualObjects(EncodeLinks(decoded), body);
  XCTAssertEqualObjects(EncodeLinks(DecodeLinks(@"No links. [brackets] and https://one.test/a.")), @"No links. [brackets] and https://one.test/a.");
}
- (void)testAddingAndRemovingLinkKeepsTextAndSupportsUndo {
  ChinottoLinkedTextView *view = [self editor:@"Read this title today"];
  NSRange range = NSMakeRange(5, 10);
  NSAttributedString *linked = [[NSAttributedString alloc] initWithString:@"this title" attributes:@{NSLinkAttributeName:[NSURL URLWithString:@"https://example.test/article"]}];
  [view.undoManager beginUndoGrouping];
  [view replaceRange:range with:linked];
  [view.undoManager endUndoGrouping];
  XCTAssertEqualObjects(view.text, @"Read this title today");
  XCTAssertEqualObjects(EncodeLinks(view.attributedText), @"Read [this title](https://example.test/article) today");
  [view.undoManager undo];
  XCTAssertEqualObjects(EncodeLinks(view.attributedText), @"Read this title today");
  [view.undoManager redo];
  XCTAssertEqualObjects(EncodeLinks(view.attributedText), @"Read [this title](https://example.test/article) today");
}
- (void)testNativePastePreservesThreeHTMLDestinationsAndCopy {
  NSString *html = @"<p>For Alexey</p><p><a href='https://one.test/a'>First</a></p><p><a href=\"https://two.test/b?q=1&amp;x=2\">Second</a></p><p><a href='https://three.test/c'>Third</a><img src='https://never-load.test/image'></p>";
  UIPasteboard.generalPasteboard.items = @[@{UTTypeHTML.identifier:[html dataUsingEncoding:NSUTF8StringEncoding]}];
  ChinottoLinkedTextView *view = [self editor:@""];
  [view paste:nil];
  NSString *body = EncodeLinks(view.attributedText);
  XCTAssertTrue([body containsString:@"[First](https://one.test/a)"]);
  XCTAssertTrue([body containsString:@"[Second](https://two.test/b?q=1&x=2)"]);
  XCTAssertTrue([body containsString:@"[Third](https://three.test/c)"]);
  XCTAssertFalse([body containsString:@"never-load"]);
  view.selectedRange = NSMakeRange(0, view.text.length);
  [view copy:nil];
  XCTAssertTrue([UIPasteboard.generalPasteboard.string containsString:@"https://three.test/c"]);
  ChinottoLinkedTextView *other = [self editor:@""];
  [other paste:nil];
  XCTAssertEqualObjects(EncodeLinks(other.attributedText), body);
}
- (void)testPlainTextPasteReopensLabelledLinksAndRejectsExecutableURLs {
  UIPasteboard.generalPasteboard.string = @"[Title](https://example.test/a)";
  ChinottoLinkedTextView *view = [self editor:@"Intro "];
  view.selectedRange = NSMakeRange(view.text.length, 0);
  [view paste:nil];
  XCTAssertEqualObjects(view.text, @"Intro Title");
  XCTAssertEqualObjects(EncodeLinks(view.attributedText), @"Intro [Title](https://example.test/a)");
  XCTAssertNil(WebURL(@"javascript:alert(1)"));
  XCTAssertNil(WebURL(@"https://user:password@example.test"));
}
- (void)testEditMenuOffersAddAndOpenWhileKeepingTheDraft {
  ChinottoLinkedTextView *view = [self editor:@"Title https://example.test/a"];
  UIMenu *add = [view textView:view editMenuForTextInRange:NSMakeRange(0, 5) suggestedActions:@[]];
  XCTAssertEqualObjects(((UIAction *)add.children.firstObject).title, @"Add Link…");
  UIMenu *open = [view textView:view editMenuForTextInRange:NSMakeRange(12, 0) suggestedActions:@[]];
  XCTAssertEqualObjects(((UIAction *)open.children.firstObject).title, @"Open Link");
  XCTAssertEqualObjects(view.text, @"Title https://example.test/a");
}
- (void)testStaleJavaScriptValueCannotEraseNativeEdits {
  ChinottoLinkedTextView *view = [self editor:@"old"];
  [view replaceRange:NSMakeRange(3, 0) with:[[NSAttributedString alloc] initWithString:@" new"]];
  view.value = @"old";
  [view didSetProps:@[@"value"]];
  XCTAssertEqualObjects(view.text, @"old new");
  view.mostRecentEventCount = view.eventCount;
  view.value = @"";
  [view didSetProps:@[@"value", @"mostRecentEventCount"]];
  XCTAssertEqualObjects(view.text, @"");
}
- (void)testMultilineLinkAndAnEmptyPasteRetainTextAndDestinations {
  NSAttributedString *link = [[NSAttributedString alloc] initWithString:@"one\n\ntwo" attributes:@{NSLinkAttributeName:[NSURL URLWithString:@"https://example.test/a"]}];
  NSString *encoded = EncodeLinks(link);
  XCTAssertEqualObjects(encoded, @"[one](https://example.test/a)\n\n[two](https://example.test/a)");
  XCTAssertEqualObjects(DecodeLinks(encoded).string, link.string);
  ChinottoLinkedTextView *view = [self editor:@"Keep these words"];
  view.selectedRange = NSMakeRange(0, view.text.length);
  UIPasteboard.generalPasteboard.items = @[];
  [view paste:nil];
  XCTAssertEqualObjects(view.text, @"Keep these words");
}
- (void)testFocusRequestsWorkWithoutALegacyReactBridge {
  UIWindow *window = nil;
  for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
    if ([scene isKindOfClass:UIWindowScene.class]) window = ((UIWindowScene *)scene).windows.firstObject;
    if (window) break;
  }
  XCTAssertNotNil(window);
  ChinottoLinkedTextView *view = [self editor:@"Keep the draft"];
  [window.rootViewController.view addSubview:view];
  view.focusRequest = 1;
  XCTAssertTrue(view.isFirstResponder);
  view.blurRequest = 1;
  XCTAssertFalse(view.isFirstResponder);
  XCTAssertEqualObjects(view.text, @"Keep the draft");
  [view removeFromSuperview];
}
@end
