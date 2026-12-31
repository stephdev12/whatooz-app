/**
 * Meta WhatsApp Flows - Version & Component Registry
 * 
 * Defines the supported versions, components, and their compatibility matrices
 * according to the official Meta Documentation.
 */

export const SUPPORTED_VERSIONS = ['2.1', '3.0', '3.1', '4.0', '5.0', '6.0', '6.1', '6.3'] as const;
export type FlowVersion = typeof SUPPORTED_VERSIONS[number];

export type ComponentType = 
  | 'TextHeading'
  | 'TextSubheading'
  | 'TextBody'
  | 'TextCaption'
  | 'TextInput'
  | 'TextArea'
  | 'CheckboxGroup'
  | 'RadioButtons'
  | 'RadioButtonsGroup'
  | 'Dropdown'
  | 'DatePicker'
  | 'OptIn'
  | 'Image'
  | 'PhotoPicker'
  | 'DocumentPicker'
  | 'NavigationList'
  | 'EmbeddedLink'
  | 'Form'
  | 'Footer'
  | 'Scale';

// Map of components to the minimum Flow version they require
export const COMPONENT_MIN_VERSION: Record<ComponentType, FlowVersion> = {
  TextHeading: '2.1',
  TextSubheading: '2.1',
  TextBody: '2.1',
  TextCaption: '2.1',
  TextInput: '2.1',
  TextArea: '2.1',
  CheckboxGroup: '2.1',
  RadioButtons: '2.1',
  RadioButtonsGroup: '2.1',
  Dropdown: '2.1',
  DatePicker: '2.1',
  OptIn: '2.1',
  Image: '2.1',
  Footer: '2.1',
  Form: '2.1',
  
  // Introduced in 3.0+
  EmbeddedLink: '3.0',

  // Introduced in 4.0+
  PhotoPicker: '4.0',
  DocumentPicker: '4.0',
  
  // Introduced in 5.0+
  NavigationList: '5.0',
  Scale: '5.0'
};

/**
 * Validates if a component is supported in the target Flow version.
 */
export function isComponentSupported(type: ComponentType, version: FlowVersion): boolean {
  const minVersion = COMPONENT_MIN_VERSION[type];
  if (!minVersion) return false;
  
  // Simple lexicographical comparison works for our version formats (2.1, 3.0, etc.)
  return minVersion.localeCompare(version) <= 0;
}
