import torch
from torch import nn
import torch.nn.functional as F

def block(a,b):
    return nn.Sequential(nn.Conv2d(a,b,3,padding=1,bias=False),nn.BatchNorm2d(b),nn.ReLU(),
                         nn.Conv2d(b,b,3,padding=1,bias=False),nn.BatchNorm2d(b),nn.ReLU())

class UNet(nn.Module):
    def __init__(self):
        super().__init__()
        c=[1,16,32,64,128,192]
        self.enc=nn.ModuleList(block(a,b) for a,b in zip(c,c[1:]))
        self.up=nn.ModuleList(nn.ConvTranspose2d(c[i],c[i-1],2,2) for i in range(5,1,-1))
        self.dec=nn.ModuleList(block(2*b,b) for b in reversed(c[1:-1]))
        self.out=nn.Conv2d(16,1,1)

    def forward(self,x):
        skips=[]
        for i,layer in enumerate(self.enc):
            if i:x=F.max_pool2d(x,2)
            x=layer(x)
            if i<4:skips.append(x)
        for up,dec,s in zip(self.up,self.dec,reversed(skips)):
            x=dec(torch.cat([up(x),s],1))
        return self.out(x).float()

def loss(logits,y):
    p=logits.sigmoid()
    dims=(1,2,3)
    dice=(2*(p*y).sum(dims)+1)/((p+y).sum(dims)+1)
    return 1-dice.mean()+F.binary_cross_entropy_with_logits(logits,y)

