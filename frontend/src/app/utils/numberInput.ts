/**
 * Utility helpers for robust numeric text inputs across the application.
 * Prevents invalid characters, eliminates sticky leading zeros (e.g., '05' -> '5'),
 * preserves valid decimal inputs ('0.', '0.5'), and blocks exponent/negative signs.
 */

export interface NumberSanitizeOptions {
  allowDecimal?: boolean;
  maxDecimals?: number;
  min?: number;
  max?: number;
}

/**
 * Sanitizes input string to ensure it is a clean, valid numeric string.
 */
export function cleanNumberInput(
  raw: string,
  options: NumberSanitizeOptions = {}
): string {
  if (raw === undefined || raw === null) return '';

  const {
    allowDecimal = true,
    maxDecimals,
    max
  } = options;

  let val = String(raw).trim();
  if (val === '') return '';

  // 1. Remove non-numeric characters (allow decimal point if permitted)
  if (allowDecimal) {
    val = val.replace(/[^0-9.]/g, '');
  } else {
    val = val.replace(/[^0-9]/g, '');
  }

  // 2. If user just typed '.', convert to '0.'
  if (val === '.') {
    return '0.';
  }

  // 3. Ensure at most one decimal point
  if (allowDecimal && val.includes('.')) {
    const parts = val.split('.');
    const integerPart = parts[0];
    const decimalPart = parts.slice(1).join(''); // concatenate any extra parts
    
    // Limit decimal places if maxDecimals specified
    const truncatedDecimals = (maxDecimals !== undefined) 
      ? decimalPart.slice(0, maxDecimals) 
      : decimalPart;
      
    val = `${integerPart}.${truncatedDecimals}`;
  }

  // 4. Strip redundant leading zeros: "05" -> "5", "007" -> "7", but keep "0" or "0.x"
  if (val.length > 1 && val.startsWith('0') && val[1] !== '.') {
    val = val.replace(/^0+/, '') || '0';
  }

  // 5. Check maximum constraint (e.g., max 100 for percentages)
  if (max !== undefined && val !== '' && !val.endsWith('.')) {
    const num = parseFloat(val);
    if (!isNaN(num) && num > max) {
      val = String(max);
    }
  }

  return val;
}

/**
 * Keydown handler to block non-numeric characters ('e', 'E', '+', '-') 
 * and optionally '.' from being typed into number fields.
 */
export function blockNonNumericKeys(
  e: React.KeyboardEvent<HTMLInputElement>,
  allowDecimal: boolean = true
) {
  // Disallow exponential 'e', 'E', plus '+', and minus '-'
  if (['e', 'E', '+', '-'].includes(e.key)) {
    e.preventDefault();
  }
  // Disallow decimal point if decimals are not allowed
  if (!allowDecimal && e.key === '.') {
    e.preventDefault();
  }
}

/**
 * Safely format a numeric value for display in an input field.
 * Optionally hides '0' so the placeholder shows instead of a sticky 0.
 */
export function formatNumberForInput(
  val: string | number | null | undefined,
  hideZero: boolean = true
): string {
  if (val === null || val === undefined || val === '') return '';
  const str = String(val);
  if (hideZero && (str === '0' || str === '0.0' || str === '0.00' || str === '0.000')) {
    return '';
  }
  return str;
}
