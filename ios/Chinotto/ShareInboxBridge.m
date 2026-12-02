#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(ChinottoShareInbox, NSObject)
RCT_EXTERN_METHOD(pending:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(complete:(NSString *)deliveryId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}
@end
