import React from 'react';
import { Linking } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Settings } from '../ui/Settings';

it('opens the laboratory homepage only on pressing the PROBNAYA credit', () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  const noop = () => {};
  try {
    render(<Settings page="root" onClose={noop} onBack={noop} syncLine="on" syncVerb="manage"
      onOpenSync={noop} icon="dark" onPickIcon={noop} micLine="" micDenied={false}
      onOpenSystemSettings={noop} onSeeWidget={noop} analyticsOn={false} onToggleAnalytics={noop}
      privacyOpen={false} onTogglePrivacy={noop} hasAccount onOpenDelete={noop} onOpenManifesto={noop}
      version="3.1.6" updateLine={null} deleteArmed={false} onDeleteStep={noop}
      deleteBusy={false} deleteError={null} />);
    expect(open).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('link', {name:'PROBNAYA'}));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('https://probnaya.work/');
  } finally { open.mockRestore(); }
});
