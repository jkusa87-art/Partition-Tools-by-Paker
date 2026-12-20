'use strict';
// Native Windows read-only probe. No write-capable CreateFile access, no setter IOCTLs.
// Constants are CTL_CODE values defined by winioctl.h / ntddstor.h.
const CS=String.raw`
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;
public static class PakerDiskProbe {
  const uint GENERIC_READ=0x80000000u, SHARE_READ_WRITE=3u, OPEN_EXISTING=3u;
  const uint GET_NUMBER=0x002D1080u, GET_NUMBER_EX=0x002D1084u;
  const uint GET_GEOMETRY_EX=0x000700A0u, GET_LENGTH=0x0007405Cu;
  const uint GET_ATTRIBUTES=0x000700F0u, QUERY_PROPERTY=0x002D1400u;
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true, ExactSpelling=true, EntryPoint="CreateFileW")]
  static extern SafeFileHandle CreateFile(string name,uint access,uint share,IntPtr security,uint disposition,uint flags,IntPtr template);
  [DllImport("kernel32.dll",SetLastError=true)]
  static extern bool DeviceIoControl(SafeFileHandle h,uint code,byte[] input,uint inputLen,[Out] byte[] output,uint outputLen,out uint actual,IntPtr overlapped);
  public sealed class Info {
    public uint number, deviceType, partitionNumber, sector, busType;
    public long size, geometrySize;
    public bool offline, readOnly;
    public string nativeSerial="", deviceGuid="";
    public int descriptorError, guidError;
  }
  static byte[] Query(SafeFileHandle h,uint code,int len,int minimum,byte[] input) {
    byte[] b=new byte[len]; uint n;
    if(!DeviceIoControl(h,code,input,(uint)(input==null?0:input.Length),b,(uint)b.Length,out n,IntPtr.Zero))throw new Win32Exception(Marshal.GetLastWin32Error());
    if(n<(uint)minimum||n>(uint)b.Length)throw new InvalidOperationException("Short or invalid storage descriptor");
    Array.Resize(ref b,(int)n);return b;
  }
  static uint U(byte[] b,int at){return BitConverter.ToUInt32(b,at);}
  public static Info Probe(uint number) {
    // PhysicalDrive number is constructed from a validated integer, never a renderer-supplied path.
    using(SafeFileHandle h=CreateFile(@"\\.\PhysicalDrive"+number,GENERIC_READ,SHARE_READ_WRITE,IntPtr.Zero,OPEN_EXISTING,0,IntPtr.Zero)) {
      if(h.IsInvalid)throw new Win32Exception(Marshal.GetLastWin32Error());
      Info x=new Info();byte[] n=Query(h,GET_NUMBER,12,12,null);
      x.deviceType=U(n,0);x.number=U(n,4);x.partitionNumber=U(n,8);
      if(x.deviceType!=7||x.number!=number)throw new InvalidOperationException("Physical device number does not match");
      byte[] geo=Query(h,GET_GEOMETRY_EX,1024,32,null);x.sector=U(geo,20);x.geometrySize=BitConverter.ToInt64(geo,24);
      byte[] len=Query(h,GET_LENGTH,8,8,null);x.size=BitConverter.ToInt64(len,0);
      if(x.size<=0||x.geometrySize!=x.size||x.sector==0||x.size%x.sector!=0)throw new InvalidOperationException("Inconsistent device geometry");
      byte[] attr=Query(h,GET_ATTRIBUTES,16,16,null);if(U(attr,0)<16)throw new InvalidOperationException("Invalid disk attributes");ulong flags=BitConverter.ToUInt64(attr,8);x.offline=(flags&1)!=0;x.readOnly=(flags&2)!=0;
      try {
        byte[] d=Query(h,QUERY_PROPERTY,65536,36,new byte[12]);x.busType=U(d,28);uint off=U(d,24),declared=U(d,4);
        if(declared<36||declared>(uint)d.Length)throw new InvalidOperationException("Invalid storage descriptor length");
        if(off>=36&&off<declared){int end=(int)off;while(end<(int)declared&&d[end]!=0)end++;if(end<(int)declared)x.nativeSerial=Encoding.ASCII.GetString(d,(int)off,end-(int)off).Trim();}
      }catch(Win32Exception e){x.descriptorError=e.NativeErrorCode;}catch(InvalidOperationException){x.descriptorError=-1;}
      try {
        byte[] ex=Query(h,GET_NUMBER_EX,40,40,null);
        if(U(ex,12)==x.deviceType&&U(ex,16)==x.number){byte[] guid=new byte[16];Array.Copy(ex,20,guid,0,16);Guid g=new Guid(guid);if(g!=Guid.Empty)x.deviceGuid=g.ToString("D");}
      }catch(Win32Exception e){x.guidError=e.NativeErrorCode;}catch(InvalidOperationException){x.guidError=-1;}
      return x;
    }
  }
}
`;
function makeScript(number){
  if(!Number.isSafeInteger(number)||number<0||number>0xffffffff)throw Error('Nieprawidłowy numer dysku.');
  const encoded=Buffer.from(CS,'utf8').toString('base64');
  return `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; try { Add-Type -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))) -Language CSharp; $r=[PakerDiskProbe]::Probe([uint32]${number}); $r | ConvertTo-Json -Compress } catch { @{error=[string]$_.Exception.Message} | ConvertTo-Json -Compress }`;
}
function validateProbe(raw,number){
  if(!raw||raw.error)throw Error('Nie można odczytać uchwytu dysku: '+String(raw?.error||'brak danych').slice(0,350));
  if(raw.number!==number||raw.deviceType!==7||!Number.isSafeInteger(raw.size)||raw.size<=0||raw.geometrySize!==raw.size||![512,4096].includes(raw.sector)||raw.size%raw.sector||typeof raw.offline!=='boolean'||typeof raw.readOnly!=='boolean')throw Error('Nieprawidłowe dane uchwytu dysku.');
  return {number:raw.number,size:raw.size,sector:raw.sector,offline:raw.offline,readOnly:raw.readOnly,nativeSerial:String(raw.nativeSerial||'').trim(),deviceGuid:/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(raw.deviceGuid||'')&&raw.deviceGuid!=='00000000-0000-0000-0000-000000000000'?raw.deviceGuid.toLowerCase():'',busType:Number(raw.busType)||0,descriptorError:raw.descriptorError||0,guidError:raw.guidError||0};
}
module.exports={makeScript,validateProbe,CS};
